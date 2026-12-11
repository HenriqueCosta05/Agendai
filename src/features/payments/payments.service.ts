import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNull, ne, or } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { runInScope } from '../../shared/database/db-scope.js';
import { bookings, paymentEvents } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import type { PaymentEvent } from './payments.schemas.js';

const bookingOf = ({ tenantId, bookingId }: PaymentEvent) =>
  and(eq(bookings.tenantId, tenantId), eq(bookings.id, bookingId));

@Injectable()
export class PaymentsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly clock: Clock,
  ) {}

  /** The tenant comes from the signed body, and is set before the first query. */
  receive(event: PaymentEvent) {
    const attributes = { tenant_id: event.tenantId, booking_id: event.bookingId };
    return withSpan('payment.receive', attributes, () =>
      runInScope({ tenantId: event.tenantId }, () => this.db.transaction((tx) => this.apply(tx, event))),
    );
  }

  // The record of the event and its effect commit together: a crash in between leaves neither.
  private async apply(tx: Transaction, event: PaymentEvent) {
    const [booking] = await tx.select({ id: bookings.id }).from(bookings).where(bookingOf(event)).for('update');
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    const { id: eventId, tenantId, bookingId, type, amountCents } = event;
    const recorded = await tx
      .insert(paymentEvents)
      .values({ eventId, tenantId, bookingId, type, amountCents, receivedAt: this.clock.now() })
      .onConflictDoNothing({ target: paymentEvents.eventId })
      .returning({ eventId: paymentEvents.eventId });
    if (recorded.length === 0) {
      return { duplicate: true };
    }
    await this.mark(tx, event);
    return { duplicate: false };
  }

  // A failure that arrives late must not undo a payment already confirmed.
  private async mark(tx: Transaction, event: PaymentEvent) {
    const paid = event.type === 'payment.succeeded';
    const unpaid = or(isNull(bookings.paymentStatus), ne(bookings.paymentStatus, 'paid'));
    await tx
      .update(bookings)
      .set({ paymentStatus: paid ? 'paid' : 'failed' })
      .where(and(bookingOf(event), unpaid));
  }
}
