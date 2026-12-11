import { describe, expect, it } from 'vitest';
import { reminderEvents } from './reminders.js';

const startsAt = new Date('2027-04-05T09:00:00Z');
const booking = { tenantId: 't', bookingId: 'b', startsAt };
const hoursBefore = (hours: number) => new Date(startsAt.getTime() - hours * 3_600_000);

describe('reminderEvents', () => {
  it('schedules one reminder 24 hours and one 2 hours before the start', () => {
    const events = reminderEvents(booking, hoursBefore(48));

    expect(events.map((event) => event.dueAt)).toEqual([hoursBefore(24), hoursBefore(2)]);
    expect(events[0].payload).toEqual({ bookingId: 'b', startsAt: startsAt.toISOString(), lead: '24h' });
  });

  it('schedules no reminder whose moment has already passed', () => {
    expect(reminderEvents(booking, hoursBefore(24)).map((event) => event.payload.lead)).toEqual(['2h']);
    expect(reminderEvents(booking, hoursBefore(2))).toEqual([]);
  });
});
