import { Injectable } from '@nestjs/common';
import { and, asc, eq, lte } from 'drizzle-orm';
import { waitlistEntries } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { problem } from '../../shared/errors/problem.js';
import { addEvents, cancelEvents } from '../../shared/outbox/outbox.js';
import { offerEvents } from '../../shared/outbox/waitlist-events.js';
import { isWithinBookingWindow } from '../../shared/time/booking-window.js';
import { Clock } from '../../shared/time/clock.js';
import { Suspensions } from '../absences/suspensions.js';
import type { Seat } from './class-clients.js';
import { ClassSessionsRepository, freeSeats, type ClassSession } from './class-sessions.repository.js';

const OFFER_MS = 30 * 60 * 1000;

/** The seats and the queue of a class. Callers hold the session lock before touching either. */
@Injectable()
export class ClassSeats {
  constructor(
    private readonly sessions: ClassSessionsRepository,
    private readonly suspensions: Suspensions,
    private readonly clock: Clock,
  ) {}

  get(tenantId: string, sessionId: string) {
    return this.sessions.get(tenantId, sessionId);
  }

  lock(tx: Transaction, tenantId: string, sessionId: string) {
    return this.sessions.lock(tx, tenantId, sessionId);
  }

  /** A direct booking follows the same window as any other booking. */
  assertBookable({ startsAt }: ClassSession) {
    if (!isWithinBookingWindow(startsAt, this.clock.now())) {
      throw problem(422, 'OUTSIDE_BOOKING_WINDOW', 'Book at least 1 hour and at most 60 days ahead');
    }
  }

  // Checked against the clock in the accepting transaction, so it does not depend on the expiry job having run.
  async assertOffered(tx: Transaction, { tenantId, sessionId, clientId }: Seat) {
    const [entry] = await tx
      .select({ status: waitlistEntries.status, expiresAt: waitlistEntries.expiresAt })
      .from(waitlistEntries)
      .where(
        and(
          eq(waitlistEntries.tenantId, tenantId),
          eq(waitlistEntries.sessionId, sessionId),
          eq(waitlistEntries.clientId, clientId),
        ),
      );
    if (!entry || entry.status === 'waiting' || entry.status === 'accepted') {
      throw problem(409, 'NO_ACTIVE_OFFER', 'No seat is on offer to this client');
    }
    if (entry.status === 'expired' || entry.expiresAt! <= this.clock.now()) {
      throw problem(422, 'OFFER_EXPIRED', 'The offer ran out and the seat passes to the next in line');
    }
  }

  /** Lapses the offers that ran out, then offers each free seat to the next client in line. */
  async settle(tx: Transaction, session: ClassSession) {
    await this.lapse(tx, session);
    const now = this.clock.now();
    if (now >= session.startsAt) {
      return;
    }
    // Read again: lapsing an offer released its seat.
    let free = freeSeats(await this.sessions.lock(tx, session.tenantId, session.id));
    for (const entry of await this.waiting(tx, session)) {
      if (free <= 0) {
        return;
      }
      const client = { tenantId: session.tenantId, clientId: entry.clientId };
      // A blocked client keeps the place in line, and the seat does not wait for them.
      if (!(await this.suspensions.endFor(client, tx))) {
        await this.offer(tx, session, entry.id);
        free -= 1;
      }
    }
  }

  private async lapse(tx: Transaction, { tenantId, id }: ClassSession) {
    const lapsed = await tx
      .update(waitlistEntries)
      .set({ status: 'expired' })
      .where(
        and(
          eq(waitlistEntries.tenantId, tenantId),
          eq(waitlistEntries.sessionId, id),
          eq(waitlistEntries.status, 'offered'),
          lte(waitlistEntries.expiresAt, this.clock.now()),
        ),
      )
      .returning({ id: waitlistEntries.id });
    for (const entry of lapsed) {
      await cancelEvents(tx, tenantId, entry.id);
    }
  }

  private waiting(tx: Transaction, { tenantId, id }: ClassSession) {
    return tx
      .select({ id: waitlistEntries.id, clientId: waitlistEntries.clientId })
      .from(waitlistEntries)
      .where(
        and(
          eq(waitlistEntries.tenantId, tenantId),
          eq(waitlistEntries.sessionId, id),
          eq(waitlistEntries.status, 'waiting'),
        ),
      )
      .orderBy(asc(waitlistEntries.position));
  }

  // 30 minutes, or until the class starts if that comes first.
  private async offer(tx: Transaction, { tenantId, id, startsAt }: ClassSession, entryId: string) {
    const offeredAt = this.clock.now();
    const expiresAt = new Date(Math.min(offeredAt.getTime() + OFFER_MS, startsAt.getTime()));
    await tx
      .update(waitlistEntries)
      .set({ status: 'offered', offeredAt, expiresAt })
      .where(and(eq(waitlistEntries.tenantId, tenantId), eq(waitlistEntries.id, entryId)));
    await addEvents(tx, offerEvents({ tenantId, sessionId: id, entryId, offeredAt, expiresAt }));
  }
}
