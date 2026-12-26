import { z } from 'zod';
import { instant } from '../../shared/time/date-range.schema.js';

const MAX_WINDOWS = 50;
const MAX_TIME_OFF_MS = 366 * 24 * 60 * 60 * 1000;

const wallClock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a time as HH:MM');

const weeklyWindow = z
  .object({ weekday: z.number().int().min(0).max(6), startTime: wallClock, endTime: wallClock })
  .refine((window) => window.startTime < window.endTime, {
    message: '"endTime" must be after "startTime"',
    path: ['endTime'],
  });

type Window = z.infer<typeof weeklyWindow>;

// Windows that only touch are fine: 09:00-12:00 and 12:00-18:00 share no time.
const overlap = (a: Window, b: Window) =>
  a.weekday === b.weekday && a.startTime < b.endTime && b.startTime < a.endTime;

// Two windows over the same time would offer the same slot twice.
const areDisjoint = (windows: Window[]) =>
  windows.every((window, index) => windows.slice(index + 1).every((other) => !overlap(window, other)));

export const replaceScheduleSchema = z.object({
  windows: z.array(weeklyWindow).max(MAX_WINDOWS).refine(areDisjoint, 'Windows of one weekday must not overlap'),
});

export const createTimeOffSchema = z
  .object({ startsAt: instant, endsAt: instant })
  .refine((period) => Date.parse(period.startsAt) < Date.parse(period.endsAt), {
    message: '"endsAt" must be after "startsAt"',
    path: ['endsAt'],
  })
  .refine((period) => Date.parse(period.endsAt) - Date.parse(period.startsAt) <= MAX_TIME_OFF_MS, {
    message: 'Time off can last at most 366 days',
    path: ['endsAt'],
  });

export const listTimeOffSchema = z.object({
  from: instant.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

export type ReplaceScheduleDto = z.infer<typeof replaceScheduleSchema>;
export type CreateTimeOffDto = z.infer<typeof createTimeOffSchema>;
export type ListTimeOffQuery = z.infer<typeof listTimeOffSchema>;
