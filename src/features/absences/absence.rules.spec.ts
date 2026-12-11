import { describe, expect, it } from 'vitest';
import { isFreeCancellation, suspensionEnd, type Absence } from './absence.rules.js';

const now = new Date('2027-04-30T12:00:00Z');
const DAY = 86_400_000;
const ago = (ms: number) => new Date(now.getTime() - ms);
const absence = (daysAgo: number, extraMs = 0): Absence => {
  const instant = ago(daysAgo * DAY + extraMs);
  return { at: instant, recordedAt: instant };
};

describe('RF-13 the 12 hour limit', () => {
  const startsAt = new Date('2027-05-01T12:00:00Z');
  const before = (minutes: number) => new Date(startsAt.getTime() - minutes * 60_000);

  it('is free at 12h01 and at exactly 12h, and counts at 11h59', () => {
    expect(isFreeCancellation(startsAt, before(12 * 60 + 1))).toBe(true);
    expect(isFreeCancellation(startsAt, before(12 * 60))).toBe(true);
    expect(isFreeCancellation(startsAt, new Date(before(12 * 60).getTime() + 1))).toBe(false);
    expect(isFreeCancellation(startsAt, before(11 * 60 + 59))).toBe(false);
  });
});

describe('RF-15 three absences in 30 days', () => {
  it('blocks for 7 days from the third one', () => {
    expect(suspensionEnd([absence(20), absence(10), absence(0)], now)).toEqual(ago(-7 * DAY));
    expect(suspensionEnd([absence(10), absence(0)], now)).toBeUndefined();
  });

  it('counts an absence exactly 30 days old, and not one a millisecond older', () => {
    expect(suspensionEnd([absence(30), absence(10), absence(0)], now)).toBeDefined();
    expect(suspensionEnd([absence(30, 1), absence(10), absence(0)], now)).toBeUndefined();
  });

  it('ends exactly 7 days after the third one', () => {
    const absences = [absence(9), absence(8), absence(7)];

    expect(suspensionEnd(absences, new Date(now.getTime() - 1))).toEqual(now);
    expect(suspensionEnd(absences, now)).toBeUndefined();
  });

  it('starts when a missed booking is recorded, even days after it', () => {
    const late = (daysAgo: number): Absence => ({ at: ago(daysAgo * DAY), recordedAt: now });

    expect(suspensionEnd([late(20), late(15), late(8)], now)).toEqual(ago(-7 * DAY));
  });

  it('blocks again with a fourth absence while three still fit in the window', () => {
    expect(suspensionEnd([absence(25), absence(20), absence(15), absence(0)], now)).toEqual(ago(-7 * DAY));
  });
});
