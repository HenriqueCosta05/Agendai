import { describe, expect, it } from 'vitest';
import type { User } from '../users/user.js';
import { assertReschedulable, resolveClientId, serviceMinutes } from './booking.rules.js';
import type { BookingRecord } from './booking.view.js';

const userAs = (role: User['role']): User => ({ id: 'me', tenantId: 't', name: 'n', email: 'e@example.com', role });

const booking: BookingRecord = {
  id: 'b',
  professionalId: 'p',
  serviceId: 's',
  clientId: 'me',
  classSessionId: null,
  status: 'confirmed',
  paymentStatus: null,
  bufferMin: 10,
  startsAt: new Date('2027-03-29T08:00:00Z'),
  blockedUntil: new Date('2027-03-29T09:00:00Z'),
  timeZone: 'Europe/Lisbon',
};

const before = new Date('2027-03-28T08:00:00Z');

describe('resolveClientId', () => {
  it('keeps a client to their own id', () => {
    expect(resolveClientId(userAs('client'))).toBe('me');
    expect(() => resolveClientId(userAs('client'), 'other')).toThrow(/only book for themself/);
  });

  it('makes an admin name the client', () => {
    expect(resolveClientId(userAs('admin'), 'other')).toBe('other');
    expect(() => resolveClientId(userAs('admin'))).toThrow(/clientId is required/);
  });
});

describe('rescheduling rules', () => {
  it('accepts only an upcoming, active booking that records its service', () => {
    expect(() => assertReschedulable(booking, before, 'client')).not.toThrow();
    expect(() => assertReschedulable({ ...booking, status: 'cancelled' }, before, 'admin')).toThrow();
    expect(() => assertReschedulable({ ...booking, serviceId: null }, before, 'admin')).toThrow();
    expect(() => assertReschedulable(booking, booking.startsAt, 'admin')).toThrow();
  });

  it('asks a client, not an admin, for 12 hours of notice, exactly 12 included', () => {
    const exactly = new Date(booking.startsAt.getTime() - 12 * 3_600_000);
    const late = new Date(exactly.getTime() + 1);

    expect(() => assertReschedulable(booking, exactly, 'client')).not.toThrow();
    expect(() => assertReschedulable(booking, late, 'client')).toThrow(/at least 12 hours/);
    expect(() => assertReschedulable(booking, late, 'admin')).not.toThrow();
  });

  it('never moves a seat of a class nor a booking without a service, however early', () => {
    for (const role of ['client', 'admin'] as const) {
      expect(() => assertReschedulable({ ...booking, classSessionId: 'c' }, before, role)).toThrow(/seat in a class/);
      expect(() => assertReschedulable({ ...booking, serviceId: null }, before, role)).toThrow();
    }
  });

  it('reads the service length from the period, without the buffer', () => {
    expect(serviceMinutes(booking)).toBe(50);
  });
});
