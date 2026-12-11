import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Transaction } from '../../shared/database/transaction.js';
import { withSpan } from '../../shared/tracing/span.js';
import { ClassClients, type Seat } from './class-clients.js';
import { ClassSeats } from './class-seats.js';
import type { ClassSession } from './class-sessions.repository.js';
import { toSeatView } from './class-views.js';
import { SeatClaim } from './seat-claim.js';

export type SeatRequest = Seat & { idempotencyKey: string };

type UnderLock = (tx: Transaction, session: ClassSession) => Promise<void>;

@Injectable()
export class EnrollmentService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly seats: ClassSeats,
    private readonly clients: ClassClients,
    private readonly claims: SeatClaim,
  ) {}

  /** Books a free seat. Offers that ran out pass on first, so a newcomer cannot jump the queue. */
  book(request: SeatRequest) {
    return this.take(request, async (tx, session) => {
      this.seats.assertBookable(session);
      await this.seats.settle(tx, session);
    });
  }

  /** Takes the seat offered to this client from the waitlist. */
  accept(request: SeatRequest) {
    return this.take(request, (tx) => this.seats.assertOffered(tx, request));
  }

  private take(request: SeatRequest, prepare: UnderLock) {
    const attributes = { tenant_id: request.tenantId, class_session_id: request.sessionId };
    return withSpan('class.take_seat', attributes, async () => {
      const session = await this.seats.get(request.tenantId, request.sessionId);
      // A retry after a lost response finds the seat it already made.
      const seated = await this.clients.seatOf(request);
      if (seated?.idempotencyKey === request.idempotencyKey) {
        return toSeatView(session, seated.id, request.clientId);
      }
      await this.clients.assertMayBook(request);
      const bookingId = await this.db.transaction(async (tx) => {
        const locked = await this.seats.lock(tx, request.tenantId, request.sessionId);
        await this.clients.assertNotSeated(request, tx);
        await prepare(tx, locked);
        return this.claims.claim(tx, locked, request, request.idempotencyKey);
      });
      return toSeatView(session, bookingId, request.clientId);
    });
  }
}
