import { describe, expect, it } from 'vitest';
import { createBookingSchema, listBookingsSchema, rescheduleBookingSchema } from './bookings.schemas.js';

describe('booking schemas', () => {
  it('writes ids in lower case, as the database returns them', () => {
    const upper = '6F1F6A7E-2B0E-4F6A-9D0A-1F2B3C4D5E6F';
    const body = { professionalId: upper, serviceId: upper, clientId: upper, startsAt: '2027-03-29T09:00:00Z' };

    expect(createBookingSchema.parse(body).clientId).toBe(upper.toLowerCase());
  });

  it('requires an offset on the start', () => {
    expect(rescheduleBookingSchema.safeParse({ startsAt: '2027-03-29T09:00:00' }).success).toBe(false);
    expect(rescheduleBookingSchema.safeParse({ startsAt: '2027-03-29T09:00:00+01:00' }).success).toBe(true);
  });

  it('refuses years that date arithmetic and the database cannot handle', () => {
    for (const startsAt of ['0000-01-01T00:00:00Z', '9999-12-31T23:59:59-12:00']) {
      expect(rescheduleBookingSchema.safeParse({ startsAt }).success).toBe(false);
    }
  });

  it('limits a listing to 31 days, in order', () => {
    const from = '2027-03-01T00:00:00Z';

    expect(listBookingsSchema.safeParse({ from, to: '2027-04-01T00:00:00Z' }).success).toBe(true);
    expect(listBookingsSchema.safeParse({ from, to: '2027-04-02T00:00:00Z' }).success).toBe(false);
    expect(listBookingsSchema.safeParse({ from, to: from }).success).toBe(false);
  });
});
