import { describe, expect, it } from 'vitest';
import { createTimeOffSchema, replaceScheduleSchema } from './schedules.schemas.js';

const window = (startTime: string, endTime: string, weekday = 1) => ({ weekday, startTime, endTime });
const accepts = (...windows: ReturnType<typeof window>[]) => replaceScheduleSchema.safeParse({ windows }).success;

describe('weekly schedule', () => {
  it('accepts an empty week, touching windows and the same hours on two days', () => {
    expect(accepts()).toBe(true);
    expect(accepts(window('09:00', '12:00'), window('12:00', '18:00'))).toBe(true);
    expect(accepts(window('09:00', '12:00', 1), window('09:00', '12:00', 2))).toBe(true);
  });

  it('refuses overlapping, inverted and malformed windows', () => {
    expect(accepts(window('09:00', '12:00'), window('11:00', '13:00'))).toBe(false);
    expect(accepts(window('12:00', '09:00'))).toBe(false);
    expect(accepts(window('9:00', '12:00'))).toBe(false);
    expect(accepts(window('09:00', '24:00'))).toBe(false);
    expect(accepts(window('09:00', '12:00', 7))).toBe(false);
  });
});

describe('time off', () => {
  const parse = (startsAt: string, endsAt: string) => createTimeOffSchema.safeParse({ startsAt, endsAt }).success;

  it('needs offsets, an end after the start and at most 366 days', () => {
    expect(parse('2027-04-05T09:00:00+01:00', '2027-04-05T10:00:00+01:00')).toBe(true);
    expect(parse('2027-04-05T09:00:00', '2027-04-05T10:00:00')).toBe(false);
    expect(parse('2027-04-05T10:00:00Z', '2027-04-05T10:00:00Z')).toBe(false);
    expect(parse('2027-01-01T00:00:00Z', '2028-02-01T00:00:00Z')).toBe(false);
  });
});
