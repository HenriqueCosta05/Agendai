import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { professionals } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { problem } from '../../shared/errors/problem.js';
import { cancelEvents } from '../../shared/outbox/outbox.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import type { User } from '../users/user.js';
import { assertMarkable } from './booking.rules.js';
import { toBookingView, type BookingRecord, type BookingView } from './booking.view.js';
import { BookingsRepository } from './bookings.repository.js';

export type Attendance = 'completed' | 'no_show';

@Injectable()
export class AttendanceService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly repository: BookingsRepository,
    private readonly clock: Clock,
  ) {}

  async mark(user: User, id: string, status: Attendance): Promise<BookingView> {
    const attributes = { tenant_id: user.tenantId, booking_id: id };
    await withSpan('booking.attendance', attributes, () =>
      this.db.transaction((tx) => this.apply(tx, user, { id, status })),
    );
    return toBookingView(await this.repository.findById(user.tenantId, id));
  }

  private async apply(tx: Transaction, user: User, { id, status }: { id: string; status: Attendance }) {
    const booking = await this.findOwn(tx, user, id);
    const now = this.clock.now();
    assertMarkable(booking, now);
    if (booking.status === status) {
      return;
    }
    const missed = status === 'no_show';
    const absence = { absenceAt: missed ? booking.startsAt : null, absenceRecordedAt: missed ? now : null };
    await this.repository.close(tx, user.tenantId, id, { status, ...absence });
    await cancelEvents(tx, user.tenantId, id);
  }

  // Another tenant's booking does not exist (404); a colleague's booking is not yours to mark (403).
  private async findOwn(tx: Transaction, user: User, id: string): Promise<BookingRecord> {
    const booking = await this.repository.lockForUpdate(tx, user.tenantId, id);
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    const [own] = await tx
      .select({ id: professionals.id })
      .from(professionals)
      .where(
        and(
          eq(professionals.tenantId, user.tenantId),
          eq(professionals.id, booking.professionalId),
          eq(professionals.userId, user.id),
        ),
      );
    if (!own) {
      throw problem(403, 'FORBIDDEN', 'Only the professional of the booking records attendance');
    }
    return booking;
  }
}
