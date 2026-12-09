import { describe, expect, it } from 'vitest';
import { addDays, listDates, localDateOf, toZonedIso, weekdayOf, zonedToInstant } from './calendar.js';

describe('zonedToInstant', () => {
  it('reads a wall-clock time in the zone of the unit', () => {
    expect(zonedToInstant('2026-03-02', '09:00', 'America/Sao_Paulo').toISOString()).toBe('2026-03-02T12:00:00.000Z');
  });

  it('applies the offset in force on the day, across a daylight saving change', () => {
    // New York starts DST at 02:00 on 2026-03-08, so 09:00 is UTC-4 that day and UTC-5 the day before.
    expect(zonedToInstant('2026-03-08', '09:00', 'America/New_York').toISOString()).toBe('2026-03-08T13:00:00.000Z');
    expect(zonedToInstant('2026-03-07', '09:00', 'America/New_York').toISOString()).toBe('2026-03-07T14:00:00.000Z');
  });
});

const wall = (zone: string, date: string, time: string) => toZonedIso(zonedToInstant(date, time, zone), zone);

describe('daylight saving edges', () => {
  it.each([
    ['Europe/Lisbon', '2027-03-28', '01:30', '2027-03-28T02:30:00+01:00'],
    ['America/New_York', '2027-03-14', '02:30', '2027-03-14T03:30:00-04:00'],
    ['America/Santiago', '2027-09-05', '00:00', '2027-09-05T01:00:00-03:00'],
  ])('moves a time %s skips on %s forward', (zone, date, time, expected) => {
    expect(wall(zone, date, time)).toBe(expected);
  });

  it.each([
    ['Europe/Lisbon', '2027-10-31', '2027-10-31T01:30:00+01:00'],
    ['America/New_York', '2027-11-07', '2027-11-07T01:30:00-04:00'],
  ])('takes the first occurrence of a time %s repeats', (zone, date, expected) => {
    expect(wall(zone, date, '01:30')).toBe(expected);
  });

  it('keeps 9h local after Lisbon moves its clocks back', () => {
    expect(wall('Europe/Lisbon', '2027-10-31', '09:00')).toBe('2027-10-31T09:00:00+00:00');
  });
});

describe('zoned output', () => {
  it('writes the wall clock with the offset of the zone', () => {
    const instant = new Date('2027-03-02T12:00:00Z');

    expect(toZonedIso(instant, 'America/Sao_Paulo')).toBe('2027-03-02T09:00:00-03:00');
    expect(toZonedIso(instant, 'Asia/Kolkata')).toBe('2027-03-02T17:30:00+05:30');
  });

  it('changes the offset on the day Lisbon moves its clocks', () => {
    expect(toZonedIso(new Date('2027-03-27T09:00:00Z'), 'Europe/Lisbon')).toBe('2027-03-27T09:00:00+00:00');
    expect(toZonedIso(new Date('2027-03-28T08:00:00Z'), 'Europe/Lisbon')).toBe('2027-03-28T09:00:00+01:00');
  });

  it('switches offset exactly at the transition', () => {
    expect(toZonedIso(new Date('2027-03-28T00:59:59Z'), 'Europe/Lisbon')).toBe('2027-03-28T00:59:59+00:00');
    expect(toZonedIso(new Date('2027-03-28T01:00:00Z'), 'Europe/Lisbon')).toBe('2027-03-28T02:00:00+01:00');
  });

  it('reads the local date, which can differ from the UTC date', () => {
    expect(localDateOf(new Date('2027-03-02T01:00:00Z'), 'America/Sao_Paulo')).toBe('2027-03-01');
  });
});

describe('calendar dates', () => {
  it('lists dates from one to another, both included', () => {
    expect(listDates('2026-02-28', '2026-03-01')).toEqual(['2026-02-28', '2026-03-01']);
  });

  it('ends at the last four-digit date, and lists nothing backwards', () => {
    expect(listDates('9999-12-30', '9999-12-31')).toEqual(['9999-12-30', '9999-12-31']);
    expect(listDates('2026-03-02', '2026-03-01')).toEqual([]);
  });

  it('moves across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('numbers weekdays from Sunday as 0, like schedules.weekday', () => {
    expect(weekdayOf('2026-03-01')).toBe(0);
    expect(weekdayOf('2026-03-02')).toBe(1);
  });
});
