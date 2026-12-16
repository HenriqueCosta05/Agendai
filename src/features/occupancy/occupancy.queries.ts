import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { overlapping, periodEnd, periodStart, type TimeSpan } from '../../shared/database/ranges.js';
import { bookings, classSessions, professionals, units } from '../../shared/database/schema.js';
import type { Executor } from '../../shared/database/transaction.js';
import type { BusyPeriod } from '../availability/availability.calculator.js';
import type { Professionals } from '../availability/availability.queries.js';

export const findUnits = (db: Executor, tenantId: string, unitId?: string) =>
  db
    .select({ id: units.id, name: units.name, timeZone: units.timezone })
    .from(units)
    .where(and(eq(units.tenantId, tenantId), unitId ? eq(units.id, unitId) : undefined))
    .orderBy(units.name, units.id);

export const findStaff = (db: Executor, tenantId: string) =>
  db
    .select({ id: professionals.id, unitId: professionals.unitId })
    .from(professionals)
    .where(eq(professionals.tenantId, tenantId));

// A kept slot, attended or not. A cancellation, late or not, freed the time. Class seats share their class's time.
const findBookedTime = (db: Executor, { tenantId, ids }: Professionals, span: TimeSpan): Promise<BusyPeriod[]> =>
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
        isNull(bookings.classSessionId),
        inArray(bookings.status, ['pending', 'confirmed', 'completed', 'no_show']),
        overlapping(bookings.period, span),
      ),
    );

const findClassTime = async (db: Executor, { tenantId, ids }: Professionals, span: TimeSpan): Promise<BusyPeriod[]> => {
  const rows = await db
    .select({
      professionalId: classSessions.professionalId,
      start: periodStart(classSessions.period),
      end: periodEnd(classSessions.period),
    })
    .from(classSessions)
    .where(
      and(
        eq(classSessions.tenantId, tenantId),
        inArray(classSessions.professionalId, ids),
        overlapping(classSessions.period, span),
      ),
    );
  return rows as BusyPeriod[];
};

export const findBusy = async (db: Executor, own: Professionals, span: TimeSpan) => {
  const [booked, classes] = await Promise.all([findBookedTime(db, own, span), findClassTime(db, own, span)]);
  return [...booked, ...classes];
};

const countWhere = (statuses: string) => sql<number>`count(*) FILTER (WHERE ${sql.raw(statuses)})::int`;

/** Bookings that started inside the span and whose outcome is known. */
export const findOutcomes = async (db: Executor, { tenantId, ids }: Professionals, span: TimeSpan) => {
  const [counted] = await db
    .select({
      attended: countWhere(`status = 'completed'`),
      absences: countWhere(`status IN ('no_show', 'late_cancel')`),
    })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        inArray(bookings.professionalId, ids),
        sql`lower(${bookings.period}) >= ${span.start.toISOString()}::timestamptz`,
        sql`lower(${bookings.period}) < ${span.end.toISOString()}::timestamptz`,
      ),
    );
  return counted;
};
