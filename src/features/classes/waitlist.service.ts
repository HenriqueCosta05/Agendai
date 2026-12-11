import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, eq, inArray, lte, max } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { waitlistEntries } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { problem } from '../../shared/errors/problem.js';
import { Clock } from '../../shared/time/clock.js';
import { ClassClients, type Seat } from './class-clients.js';
import { ClassSeats } from './class-seats.js';
import { freeSeats, type ClassSession } from './class-sessions.repository.js';

const inLine = ['waiting', 'offered'] as const;

const queueOf = ({ tenantId, sessionId }: Seat) =>
  and(eq(waitlistEntries.tenantId, tenantId), eq(waitlistEntries.sessionId, sessionId));

@Injectable()
export class WaitlistService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly seats: ClassSeats,
    private readonly clients: ClassClients,
    private readonly clock: Clock,
  ) {}

  async join(seat: Seat) {
    await this.seats.get(seat.tenantId, seat.sessionId);
    await this.clients.assertMayBook(seat);
    return this.db.transaction(async (tx) => {
      const session = await this.seats.lock(tx, seat.tenantId, seat.sessionId);
      await this.assertOpen(tx, session, seat);
      return this.enqueue(tx, seat);
    });
  }

  // In this order, so that joining twice says so even when a seat has just opened.
  private async assertOpen(tx: Transaction, session: ClassSession, seat: Seat) {
    if (this.clock.now() >= session.startsAt) {
      throw problem(422, 'CLASS_ALREADY_STARTED', 'The class has already started');
    }
    await this.clients.assertNotSeated(seat, tx);
    await this.seats.settle(tx, session);
    const [already] = await tx
      .select({ id: waitlistEntries.id })
      .from(waitlistEntries)
      .where(and(queueOf(seat), eq(waitlistEntries.clientId, seat.clientId), inArray(waitlistEntries.status, inLine)));
    if (already) {
      throw problem(409, 'ALREADY_IN_WAITLIST', 'The client is already on the waitlist of this class');
    }
    if (freeSeats(await this.seats.lock(tx, seat.tenantId, seat.sessionId)) > 0) {
      throw problem(422, 'CLASS_NOT_FULL', 'The class has a free seat: book it instead');
    }
  }

  // Someone whose offer ran out, or who took a seat and left it, joins again at the end.
  private async enqueue(tx: Transaction, seat: Seat) {
    const [{ last }] = await tx
      .select({ last: max(waitlistEntries.position) })
      .from(waitlistEntries)
      .where(queueOf(seat));
    const place = { status: 'waiting' as const, position: (last ?? 0) + 1, offeredAt: null, expiresAt: null };
    const [{ id }] = await tx
      .insert(waitlistEntries)
      .values({ ...seat, ...place })
      .onConflictDoUpdate({ target: [waitlistEntries.sessionId, waitlistEntries.clientId], set: place })
      .returning({ id: waitlistEntries.id });
    const [{ position }] = await tx
      .select({ position: count() })
      .from(waitlistEntries)
      .where(and(queueOf(seat), inArray(waitlistEntries.status, inLine), lte(waitlistEntries.position, place.position)));
    return { id, classSessionId: seat.sessionId, clientId: seat.clientId, position };
  }
}
