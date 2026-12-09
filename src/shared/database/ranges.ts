import { sql, type AnyColumn } from 'drizzle-orm';

export interface TimeSpan {
  start: Date;
  end: Date;
}

// A booking blocks its professional while it is pending or confirmed, the same statuses the exclusion constraint uses.
export const activeBookingStatuses = ['pending', 'confirmed'] as const;

// The driver returns timestamptz as text, such as "2026-03-02 13:15:00+00", so each bound is parsed here.
const toInstant = (value: unknown) => new Date(String(value));
export const periodStart = (period: AnyColumn) => sql<Date>`lower(${period})`.mapWith(toInstant);
export const periodEnd = (period: AnyColumn) => sql<Date>`upper(${period})`.mapWith(toInstant);

export const overlapping = (period: AnyColumn, span: TimeSpan) =>
  sql`${period} && tstzrange(${span.start}, ${span.end}, '[)')`;

/** The text form of a half-open range, for a tstzrange column. */
export const toRange = ({ start, end }: TimeSpan) => `[${start.toISOString()},${end.toISOString()})`;
