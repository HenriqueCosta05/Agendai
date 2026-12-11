import { Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { toRange } from '../../shared/database/ranges.js';
import { bookings, waitlistEntries } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { problem } from '../../shared/errors/problem.js';
import { addEvents, cancelEvents } from '../../shared/outbox/outbox.js';
import { reminderEvents } from '../../shared/outbox/reminders.js';
import { Clock } from '../../shared/time/clock.js';
import type { Seat } from './class-clients.js';
import { ClassSessionsRepository, freeSeats, type ClassSession } from './class-sessions.repository.js';

export const classFull = () => problem(409, 'CLASS_FULL', 'Every seat of this class is taken or on offer');

/** Turns a free seat, or the one held for this client, into a booking. The caller holds the session lock. */
@Injectable()
export class SeatClaim {
  constructor(
    private readonly sessions: ClassSessionsRepository,
    private readonly clock: Clock,
  ) {}

  async claim(tx: Transaction, session: ClassSession, seat: Seat, idempotencyKey: string): Promise<string> {
    // Leaving the queue first releases the seat held for this client, if one was.
    await this.leaveQueue(tx, seat);
    if (freeSeats(await this.sessions.lock(tx, seat.tenantId, session.id)) <= 0) {
      throw classFull();
    }
    const [{ id }] = await tx
      .insert(bookings)
      .values({
        tenantId: seat.tenantId,
        clientId: seat.clientId,
        classSessionId: session.id,
        professionalId: session.professionalId,
        serviceId: session.serviceId,
        period: toRange({ start: session.startsAt, end: session.blockedUntil }),
        bufferMin: session.bufferMin,
        status: 'confirmed',
        idempotencyKey,
      })
      .returning({ id: bookings.id });
    const reminded = { tenantId: seat.tenantId, bookingId: id, startsAt: session.startsAt };
    await addEvents(tx, reminderEvents(reminded, this.clock.now()));
    return id;
  }

  private async leaveQueue(tx: Transaction, { tenantId, sessionId, clientId }: Seat) {
    const left = await tx
      .update(waitlistEntries)
      .set({ status: 'accepted' })
      .where(
        and(
          eq(waitlistEntries.tenantId, tenantId),
          eq(waitlistEntries.sessionId, sessionId),
          eq(waitlistEntries.clientId, clientId),
          inArray(waitlistEntries.status, ['waiting', 'offered']),
        ),
      )
      .returning({ id: waitlistEntries.id });
    for (const entry of left) {
      await cancelEvents(tx, tenantId, entry.id);
    }
  }
}
