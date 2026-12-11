import type { NewEvent } from './outbox.js';

export const REMINDER = 'booking.reminder';

const HOUR_MS = 60 * 60 * 1000;
export const REMINDER_LEADS = { '24h': 24 * HOUR_MS, '2h': 2 * HOUR_MS } as const;

export interface Reminded {
  tenantId: string;
  bookingId: string;
  startsAt: Date;
}

/** The reminders still ahead of `now`. A booking made 3 hours ahead gets only the 2 hour one. */
export const reminderEvents = ({ tenantId, bookingId, startsAt }: Reminded, now: Date): NewEvent[] =>
  Object.entries(REMINDER_LEADS)
    .map(([lead, ms]) => ({
      tenantId,
      type: REMINDER,
      aggregateId: bookingId,
      payload: { bookingId, startsAt: startsAt.toISOString(), lead },
      dueAt: new Date(startsAt.getTime() - ms),
    }))
    .filter((event) => event.dueAt > now);
