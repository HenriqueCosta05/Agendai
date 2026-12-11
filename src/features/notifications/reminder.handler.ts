import { Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { activeBookingStatuses, periodStart } from '../../shared/database/ranges.js';
import { bookings, professionals, services, units, users } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { OutboxHandlers, type Delivery, type OutboxHandler, type Outcome } from '../../shared/outbox/outbox.handlers.js';
import type { OutboxEvent } from '../../shared/outbox/outbox.js';
import { REMINDER, REMINDER_LEADS } from '../../shared/outbox/reminders.js';
import { Clock } from '../../shared/time/clock.js';
import { reminderMessage } from './messages.js';
import { Notifier } from './notifier.js';

const columns = {
  status: bookings.status,
  startsAt: periodStart(bookings.period),
  email: users.email,
  service: services.name,
  unit: units.name,
  timeZone: units.timezone,
};

const ofBooking = (event: OutboxEvent) =>
  and(eq(bookings.tenantId, event.tenantId), eq(bookings.id, event.aggregateId));

const findBooking = async (tx: Transaction, event: OutboxEvent) => {
  const [booking] = await tx
    .select(columns)
    .from(bookings)
    .innerJoin(users, eq(users.id, bookings.clientId))
    .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
    .innerJoin(units, eq(units.id, professionals.unitId))
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .where(ofBooking(event));
  return booking;
};

type Reminded = NonNullable<Awaited<ReturnType<typeof findBooking>>>;

// Wanted only while the booking is active, still at the time the event was made for, and not yet too late.
const isWanted = (booking: Reminded, event: OutboxEvent, now: Date) => {
  const { startsAt, lead } = event.payload as { startsAt: string; lead: string };
  const active = (activeBookingStatuses as readonly string[]).includes(booking.status);
  const nextMoment = lead === '24h' ? booking.startsAt.getTime() - REMINDER_LEADS['2h'] : booking.startsAt.getTime();
  return active && booking.startsAt.toISOString() === startsAt && now.getTime() < nextMoment;
};

@Injectable()
export class ReminderHandler implements OutboxHandler, OnModuleInit {
  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly notifier: Notifier,
    private readonly clock: Clock,
  ) {}

  onModuleInit() {
    this.handlers.register(REMINDER, this);
  }

  // Held only while deciding: a cancellation or reschedule is seen here whole, or comes after the send began.
  async lock(tx: Transaction, event: OutboxEvent) {
    await tx.select({ id: bookings.id }).from(bookings).where(ofBooking(event)).for('share');
  }

  async handle(tx: Transaction, event: OutboxEvent): Promise<Outcome | Delivery> {
    const booking = await findBooking(tx, event);
    if (!booking || !isWanted(booking, event, this.clock.now())) {
      return 'skipped';
    }
    const notification = { id: event.id, recipient: { email: booking.email }, ...reminderMessage(booking) };
    return this.notifier.prepare(tx, event.tenantId, notification);
  }
}
