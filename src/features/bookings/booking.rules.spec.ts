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
  status: 'confirmed',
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
    expect(() => assertReschedulable(booking, before)).not.toThrow();
    expect(() => assertReschedulable({ ...booking, status: 'cancelled' }, before)).toThrow();
    expect(() => assertReschedulable({ ...booking, serviceId: null }, before)).toThrow();
    expect(() => assertReschedulable(booking, booking.startsAt)).toThrow();
  });

  it('reads the service length from the period, without the buffer', () => {
    expect(serviceMinutes(booking)).toBe(50);
  });
});
