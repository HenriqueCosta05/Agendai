import { describe, expect, it } from 'vitest';
import { reminderMessage } from './messages.js';

describe('notification texts', () => {
  const occasion = {
    service: 'Massage\r\nSubject: forged',
    unit: 'Lisboa',
    startsAt: new Date('2027-04-05T08:00:00Z'),
    timeZone: 'Europe/Lisbon',
  };

  it('shows the local time of the unit and keeps a name on one line', () => {
    const { subject, text } = reminderMessage(occasion);

    expect(subject).toBe('Reminder of your booking');
    expect(text).toBe(
      'You are booked for Massage Subject: forged at Lisboa, on 2027-04-05 at 09:00 (Europe/Lisbon).',
    );
  });
});
