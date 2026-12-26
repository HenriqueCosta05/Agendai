import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { isExclusionViolation } from '../../shared/database/pg-errors.js';
import type { TimeSpan } from '../../shared/database/ranges.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { addEvents } from '../../shared/outbox/outbox.js';
import { reminderEvents } from '../../shared/outbox/reminders.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import { findTimeOff } from '../availability/availability.queries.js';
import { isOnScheduleGrid } from '../availability/schedule-grid.js';
import type { User } from '../users/user.js';
import { asConflict } from './booking-conflict.js';
import { BookingLookups } from './booking.lookups.js';
import { assertWithinWindow, outsideSchedule, resolveClientId } from './booking.rules.js';
import { toBookingView, type BookingView } from './booking.view.js';
import { BookingsRepository, type BookingRequest } from './bookings.repository.js';
import type { CreateBookingDto } from './bookings.schemas.js';

@Injectable()
export class CreateBookingService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly repository: BookingsRepository,
    private readonly lookups: BookingLookups,
    private readonly clock: Clock,
  ) {}

  create(user: User, input: CreateBookingDto, idempotencyKey: string): Promise<BookingView> {
    const request: BookingRequest = {
      tenantId: user.tenantId,
      professionalId: input.professionalId,
      serviceId: input.serviceId,
      clientId: resolveClientId(user, input.clientId),
      startsAt: new Date(input.startsAt),
      idempotencyKey,
    };
    const attributes = { tenant_id: user.tenantId, professional_id: input.professionalId };
    return withSpan('booking.create', attributes, async () => {
      // Looked up before validating: a retry after a crash may now be outside the window.
      const earlier = await this.repository.findReplay(request);
      return toBookingView(earlier ?? (await this.book(request)));
    });
  }

  private async book(request: BookingRequest) {
    const { tenantId, professionalId, startsAt } = request;
    const { timeZone } = await this.lookups.professional(tenantId, professionalId);
    const service = await this.lookups.service(tenantId, request.serviceId);
    await this.lookups.bookableClient(tenantId, request.clientId);
    assertWithinWindow(startsAt, this.clock.now());
    const { durationMin, bufferMin } = service;
    const candidate = { tenantId, professionalId, timeZone, startsAt, durationMin, bufferMin };
    if (!(await isOnScheduleGrid(this.db, candidate))) {
      throw outsideSchedule();
    }
    const end = new Date(startsAt.getTime() + (durationMin + bufferMin) * 60_000);
    return this.store(request, { start: startsAt, end }, bufferMin);
  }

  // Again, under the agenda lock: time off may have been added since the grid was read.
  private async assertStillWorking(tx: Transaction, { tenantId, professionalId }: BookingRequest, period: TimeSpan) {
    if ((await findTimeOff(tx, { tenantId, ids: [professionalId] }, period)).length > 0) {
      throw outsideSchedule();
    }
  }

  private async store(request: BookingRequest, period: { start: Date; end: Date }, bufferMin: number) {
    try {
      const id = await this.repository.transactionFor(request.professionalId, async (tx) => {
        await this.assertStillWorking(tx, request, period);
        const bookingId = await this.repository.insert(tx, request, period, bufferMin);
        const reminded = { tenantId: request.tenantId, bookingId, startsAt: request.startsAt };
        await addEvents(tx, reminderEvents(reminded, this.clock.now()));
        return bookingId;
      });
      return await this.repository.findById(request.tenantId, id);
    } catch (error) {
      // A concurrent attempt of this same request may have taken the slot.
      const own = isExclusionViolation(error) ? await this.repository.findReplay(request) : undefined;
      return own ?? asConflict(error, request);
    }
  }
}
