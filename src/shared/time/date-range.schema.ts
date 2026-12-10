import { z } from 'zod';
import { daysBetween } from './calendar.js';

const MAX_RANGE_DAYS = 31;

const isCalendarDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

// Far years break date arithmetic here and in PostgreSQL. Both formats start with the year.
const isSupportedYear = (value: string) => value >= '1900' && value < '3000';

const yearMessage = 'Expected a year from 1900 to 2999';

export const calendarDate = z
  .string()
  .refine(isCalendarDate, 'Expected a calendar date as YYYY-MM-DD')
  .refine(isSupportedYear, yearMessage);

/** An ISO 8601 instant. One without an offset is ambiguous, so it is refused. */
export const instant = z.iso.datetime({ offset: true }).refine(isSupportedYear, yearMessage);

export const isOrderedRange = (range: { from: string; to: string }) => range.from <= range.to;

export const isShortRange = (range: { from: string; to: string }) =>
  daysBetween(range.from, range.to) < MAX_RANGE_DAYS;

export const orderedRangeIssue = { message: '"to" must not be before "from"', path: ['to'] };

export const shortRangeIssue = { message: `The range can cover at most ${MAX_RANGE_DAYS} days`, path: ['to'] };
