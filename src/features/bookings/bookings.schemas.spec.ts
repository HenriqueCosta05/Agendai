import { describe, expect, it } from 'vitest';
import { listBookingsSchema, rescheduleBookingSchema } from './bookings.schemas.js';

describe('booking schemas', () => {
  it('requires an offset on the start', () => {
    expect(rescheduleBookingSchema.safeParse({ startsAt: '2027-03-29T09:00:00' }).success).toBe(false);
    expect(rescheduleBookingSchema.safeParse({ startsAt: '2027-03-29T09:00:00+01:00' }).success).toBe(true);
  });

  it('limits a listing to 31 days, in order', () => {
    const from = '2027-03-01T00:00:00Z';

    expect(listBookingsSchema.safeParse({ from, to: '2027-04-01T00:00:00Z' }).success).toBe(true);
    expect(listBookingsSchema.safeParse({ from, to: '2027-04-02T00:00:00Z' }).success).toBe(false);
    expect(listBookingsSchema.safeParse({ from, to: from }).success).toBe(false);
  });
});
