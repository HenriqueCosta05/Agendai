import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { lockAgenda } from '../../shared/database/agenda-lock.js';
import {
  activeBookingStatuses,
  overlapping,
  periodEnd,
  periodStart,
  toRange,
  type TimeSpan,
} from '../../shared/database/ranges.js';
import { bookings, classSessions, timeOff } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { toZonedIso } from '../../shared/time/calendar.js';
import { Clock } from '../../shared/time/clock.js';
import type { User } from '../users/user.js';
import { ProfessionalAgenda } from './professional-agenda.js';
import type { CreateTimeOffDto, ListTimeOffQuery } from './schedules.schemas.js';

interface Agenda {
  tenantId: string;
  professionalId: string;
}

const columns = { id: timeOff.id, start: periodStart(timeOff.period), end: periodEnd(timeOff.period) };

const toView = ({ id, start, end }: { id: string } & TimeSpan, timeZone: string) => ({
  id,
  startsAt: toZonedIso(start, timeZone),
  endsAt: toZonedIso(end, timeZone),
});

@Injectable()
export class TimeOffService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly agenda: ProfessionalAgenda,
    private readonly clock: Clock,
  ) {}

  /** The periods that end after `from`, which is now unless the caller says otherwise. */
  async list(user: User, professionalId: string, { from, limit, offset }: ListTimeOffQuery) {
    const { timeZone } = await this.agenda.findReadable(user, professionalId);
    const since = from ? new Date(from) : this.clock.now();
    const rows = await this.db
      .select(columns)
      .from(timeOff)
      .where(
        and(
          eq(timeOff.tenantId, user.tenantId),
          eq(timeOff.professionalId, professionalId),
          sql`upper(${timeOff.period}) > ${since.toISOString()}::timestamptz`,
        ),
      )
      .orderBy(sql`lower(${timeOff.period})`, timeOff.id)
      .limit(limit)
      .offset(offset);
    return rows.map((row) => toView(row, timeZone));
  }

  /** Blocks a period. What is already booked in it is not cancelled, only reported. */
  async create(tenantId: string, professionalId: string, input: CreateTimeOffDto) {
    const { timeZone } = await this.agenda.find(tenantId, professionalId);
    const span = { start: new Date(input.startsAt), end: new Date(input.endsAt) };
    const agenda = { tenantId, professionalId };
    return this.db.transaction(async (tx) => {
      // The lock of a booking: one in flight is either reported here or sees this time off and is refused.
      await lockAgenda(tx, professionalId);
      const [{ id }] = await tx
        .insert(timeOff)
        .values({ ...agenda, period: toRange(span) })
        .returning({ id: timeOff.id });
      return { ...toView({ id, ...span }, timeZone), ...(await this.overlappingWith(tx, agenda, span)) };
    });
  }

  async remove(tenantId: string, professionalId: string, id: string) {
    const deleted = await this.db
      .delete(timeOff)
      .where(and(eq(timeOff.tenantId, tenantId), eq(timeOff.professionalId, professionalId), eq(timeOff.id, id)))
      .returning({ id: timeOff.id });
    if (deleted.length === 0) {
      throw new NotFoundException('Time off not found');
    }
  }

  private async overlappingWith(tx: Transaction, { tenantId, professionalId }: Agenda, span: TimeSpan) {
    const booked = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.tenantId, tenantId),
          eq(bookings.professionalId, professionalId),
          inArray(bookings.status, [...activeBookingStatuses]),
          overlapping(bookings.period, span),
        ),
      );
    // Classes too, as one with nobody enrolled has no booking.
    const classes = await tx
      .select({ id: classSessions.id })
      .from(classSessions)
      .where(
        and(
          eq(classSessions.tenantId, tenantId),
          eq(classSessions.professionalId, professionalId),
          overlapping(classSessions.period, span),
        ),
      );
    return {
      overlappingBookingIds: booked.map((row) => row.id),
      overlappingClassSessionIds: classes.map((row) => row.id),
    };
  }
}
