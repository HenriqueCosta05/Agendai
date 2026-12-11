import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Transaction } from '../../shared/database/transaction.js';
import { cancelEvents } from '../../shared/outbox/outbox.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import { isFreeCancellation } from '../absences/absence.rules.js';
import { ClassSeats } from '../classes/class-seats.js';
import type { User } from '../users/user.js';
import { assertCancellable, isCancelled } from './booking.rules.js';
import { toBookingView, type BookingRecord, type BookingView } from './booking.view.js';
import { BookingsRepository } from './bookings.repository.js';

@Injectable()
export class CancelBookingService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly repository: BookingsRepository,
    private readonly clock: Clock,
    private readonly seats: ClassSeats,
  ) {}

  async cancel(user: User, id: string): Promise<BookingView> {
    const found = await this.repository.findVisible(user, id);
    if (!found) {
      throw new NotFoundException('Booking not found');
    }
    const attributes = { tenant_id: user.tenantId, booking_id: id };
    await withSpan('booking.cancel', attributes, () =>
      this.db.transaction(async (tx) => {
        // The class is locked before the booking, the order every change to its seats follows.
        const { classSessionId } = found;
        const session = classSessionId ? await this.seats.lock(tx, user.tenantId, classSessionId) : undefined;
        await this.apply(tx, user, found);
        if (session) {
          await this.seats.settle(tx, session);
        }
      }),
    );
    return toBookingView(await this.repository.findById(user.tenantId, id));
  }

  // Cancelling twice answers with the booking as it already is, so a retry after a lost response is safe.
  private async apply(tx: Transaction, user: User, found: BookingRecord) {
    const booking = await this.repository.lockForUpdate(tx, user.tenantId, found.id);
    if (isCancelled(booking.status)) {
      return;
    }
    const now = this.clock.now();
    assertCancellable(booking, now);
    // The 12 hour policy is the client's: a cancellation by the clinic is never held against them.
    const late = user.role === 'client' && !isFreeCancellation(booking.startsAt, now);
    const changes = late
      ? { status: 'late_cancel' as const, absenceAt: now, absenceRecordedAt: now }
      : { status: 'cancelled' as const };
    await this.repository.close(tx, user.tenantId, booking.id, changes);
    await cancelEvents(tx, user.tenantId, booking.id);
  }
}
