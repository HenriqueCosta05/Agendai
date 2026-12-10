import { describe, expect, it } from 'vitest';
import { isWithinBookingWindow } from './booking-window.js';

const now = new Date('2027-03-01T12:00:00Z');
const after = (ms: number) => new Date(now.getTime() + ms);
const HOUR = 60 * 60 * 1000;
const SIXTY_DAYS = 60 * 24 * HOUR;

describe('booking window', () => {
  it('includes both limits: 1 hour and 60 days ahead', () => {
    expect(isWithinBookingWindow(after(HOUR), now)).toBe(true);
    expect(isWithinBookingWindow(after(SIXTY_DAYS), now)).toBe(true);
  });

  it('rejects one millisecond outside either limit, and the past', () => {
    expect(isWithinBookingWindow(after(HOUR - 1), now)).toBe(false);
    expect(isWithinBookingWindow(after(SIXTY_DAYS + 1), now)).toBe(false);
    expect(isWithinBookingWindow(after(-HOUR), now)).toBe(false);
  });
});
