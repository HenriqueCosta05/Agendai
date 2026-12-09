import { describe, expect, it } from 'vitest';
import { toAvailabilityView } from './availability.presenter.js';

const slot = (startsAt: string) => ({
  professionalId: 'ana',
  startsAt: new Date(startsAt),
  endsAt: new Date(Date.parse(startsAt) + 50 * 60_000),
});

const availability = [
  {
    serviceId: 'massage',
    serviceName: 'Massage',
    durationMin: 50,
    bufferMin: 10,
    slots: [slot('2027-03-28T08:00:00Z'), slot('2027-03-28T10:00:00Z')],
  },
];

describe('toAvailabilityView', () => {
  it('writes the unit offset and drops starts less than one hour ahead', () => {
    const now = new Date('2027-03-28T08:00:00Z');

    const [service] = toAvailabilityView(availability, { timeZone: 'Europe/Lisbon', now });

    expect(service.slots).toEqual([
      { professionalId: 'ana', startsAt: '2027-03-28T11:00:00+01:00', endsAt: '2027-03-28T11:50:00+01:00' },
    ]);
  });
});
