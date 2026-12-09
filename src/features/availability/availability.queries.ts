import { and, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { activeBookingStatuses, overlapping, periodEnd, periodStart, type TimeSpan } from '../../shared/database/ranges.js';
import { bookings, professionals, schedules, services, timeOff } from '../../shared/database/schema.js';
import { addDays, zonedToInstant } from '../../shared/time/calendar.js';
import type { BusyPeriod, WeeklyWindow } from './availability.calculator.js';

/** The database or a transaction. A caller inside a transaction must pass it, or the pool can deadlock. */
export type Executor = Pick<NodePgDatabase, 'select'>;

export interface Professionals {
  tenantId: string;
  ids: string[];
}

/** From local midnight of `from` to local midnight after `to`. */
export const localSpan = (from: string, to: string, timeZone: string): TimeSpan => ({
  start: zonedToInstant(from, '00:00', timeZone),
  end: zonedToInstant(addDays(to, 1), '00:00', timeZone),
});

// Group services (capacity above one) are sold through class sessions, not single slots.
export const findIndividualServices = (db: Executor, tenantId: string, serviceId?: string) =>
  db
    .select({ id: services.id, name: services.name, durationMin: services.durationMin, bufferMin: services.bufferMin })
    .from(services)
    .where(
      and(
        eq(services.tenantId, tenantId),
        eq(services.capacity, 1),
        serviceId ? eq(services.id, serviceId) : undefined,
      ),
    )
    .orderBy(services.name);

export const findProfessionalIds = async (db: Executor, tenantId: string, unitId: string) => {
  const rows = await db
    .select({ id: professionals.id })
    .from(professionals)
    .where(and(eq(professionals.tenantId, tenantId), eq(professionals.unitId, unitId)));
  return rows.map((row) => row.id);
};

export const findWindows = (db: Executor, { tenantId, ids }: Professionals): Promise<WeeklyWindow[]> =>
  db
    .select({
      professionalId: schedules.professionalId,
      weekday: schedules.weekday,
      startTime: schedules.startTime,
      endTime: schedules.endTime,
    })
    .from(schedules)
    .where(and(eq(schedules.tenantId, tenantId), inArray(schedules.professionalId, ids)));

export const findTimeOff = (db: Executor, { tenantId, ids }: Professionals, span: TimeSpan): Promise<BusyPeriod[]> =>
  db
    .select({
      professionalId: timeOff.professionalId,
      start: periodStart(timeOff.period),
      end: periodEnd(timeOff.period),
    })
    .from(timeOff)
    .where(and(eq(timeOff.tenantId, tenantId), inArray(timeOff.professionalId, ids), overlapping(timeOff.period, span)));

export const findActiveBookings = (
  db: Executor,
  { tenantId, ids }: Professionals,
  span: TimeSpan,
): Promise<BusyPeriod[]> =>
  db
    .select({
      professionalId: bookings.professionalId,
      start: periodStart(bookings.period),
      end: periodEnd(bookings.period),
    })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        inArray(bookings.professionalId, ids),
        inArray(bookings.status, [...activeBookingStatuses]),
        overlapping(bookings.period, span),
      ),
    );
