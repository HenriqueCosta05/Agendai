import { Injectable, NotFoundException } from '@nestjs/common';
import type { Transaction } from '../../shared/database/transaction.js';
import { addEvents, cancelEvents } from '../../shared/outbox/outbox.js';
import { reminderEvents } from '../../shared/outbox/reminders.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import { isOnScheduleGrid } from '../availability/schedule-grid.js';
import type { User } from '../users/user.js';
import { asConflict } from './booking-conflict.js';
import { assertReschedulable, assertWithinWindow, outsideSchedule, serviceMinutes } from './booking.rules.js';
import { toBookingView, type BookingRecord, type BookingView } from './booking.view.js';
import { BookingsRepository } from './bookings.repository.js';

interface Move {
  tenantId: string;
  booking: BookingRecord;
  startsAt: Date;
  role: User['role'];
}

@Injectable()
export class RescheduleBookingService {
  constructor(
    private readonly repository: BookingsRepository,
    private readonly clock: Clock,
  ) {}

  async reschedule(user: User, id: string, startsAt: Date): Promise<BookingView> {
    const found = await this.repository.findVisible(user, id);
    if (!found) {
      throw new NotFoundException('Booking not found');
    }
    const move = { tenantId: user.tenantId, booking: found, startsAt, role: user.role };
    const attributes = { tenant_id: user.tenantId, booking_id: id };
    await withSpan('booking.reschedule', attributes, () => this.apply(move));
    return toBookingView(await this.repository.findById(user.tenantId, id));
  }

  // One transaction: if the new time is refused, the booking keeps its old one.
  private async apply({ tenantId, booking, startsAt, role }: Move) {
    const { professionalId, id } = booking;
    try {
      await this.repository.transactionFor(professionalId, async (tx) => {
        const current = await this.repository.lockForUpdate(tx, tenantId, id);
        await this.validate(tx, { tenantId, booking: current, startsAt, role });
        const length = current.blockedUntil.getTime() - current.startsAt.getTime();
        const period = { start: startsAt, end: new Date(startsAt.getTime() + length) };
        await this.repository.move(tx, tenantId, id, period);
        await this.remindAgain(tx, { tenantId, bookingId: id, startsAt });
      });
    } catch (error) {
      asConflict(error, { tenantId, professionalId, startsAt });
    }
  }

  // The reminders of the old time are cancelled before the new ones are written.
  private async remindAgain(tx: Transaction, reminded: { tenantId: string; bookingId: string; startsAt: Date }) {
    await cancelEvents(tx, reminded.tenantId, reminded.bookingId);
    await addEvents(tx, reminderEvents(reminded, this.clock.now()));
  }

  private async validate(tx: Transaction, { tenantId, booking, startsAt, role }: Move) {
    const now = this.clock.now();
    assertReschedulable(booking, now, role);
    assertWithinWindow(startsAt, now);
    const { professionalId, timeZone, bufferMin } = booking;
    const durationMin = serviceMinutes(booking);
    const candidate = { tenantId, professionalId, timeZone, startsAt, durationMin, bufferMin };
    if (!(await isOnScheduleGrid(tx, candidate))) {
      throw outsideSchedule();
    }
  }
}
