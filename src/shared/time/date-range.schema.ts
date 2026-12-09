import { z } from 'zod';
import { daysBetween } from './calendar.js';

const MAX_RANGE_DAYS = 31;

const isCalendarDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export const calendarDate = z.string().refine(isCalendarDate, 'Expected a calendar date as YYYY-MM-DD');

export const isOrderedRange = (range: { from: string; to: string }) => range.from <= range.to;

export const isShortRange = (range: { from: string; to: string }) =>
  daysBetween(range.from, range.to) < MAX_RANGE_DAYS;

export const orderedRangeIssue = { message: '"to" must not be before "from"', path: ['to'] };

export const shortRangeIssue = { message: `The range can cover at most ${MAX_RANGE_DAYS} days`, path: ['to'] };
