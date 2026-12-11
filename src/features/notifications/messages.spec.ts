import { describe, expect, it } from 'vitest';
import { reminderMessage } from './messages.js';

const occasion = {
  service: 'Massage\r\nSubject: forged',
  unit: 'Lisboa',
  startsAt: new Date('2027-04-05T08:00:00Z'),
  timeZone: 'Europe/Lisbon',
};

const nameInText = (service: string) => reminderMessage({ ...occasion, service }).text.split(' at Lisboa')[0];

const unsafeNames = [
  ['a link', 'Pay at https://evil.example/pay now', 'Pay at [link removed] now'],
  ['a www address', 'www.evil.example/x', '[link removed]'],
  ['a bare domain, which mail clients also link', 'Go to evil.example/pay', 'Go to evil. example/pay'],
  ['an e-mail address', 'Write to a@evil.example', 'Write to a@evil. example'],
  ['a domain hidden by a zero-width space', 'evil​.example', 'evil. example'],
  ['full-width letters and dot', 'ｅｖｉｌ．ｅｘａｍｐｌｅ', 'evil. example'],
  ['an ideographic full stop', 'evil。example', 'evil. example'],
  ['bidirectional overrides', 'Mass‮age⁦', 'Massage'],
];

describe('notification texts', () => {
  it('shows the local time of the unit and keeps a name on one line', () => {
    const { subject, text } = reminderMessage(occasion);

    expect(subject).toBe('Reminder of your booking');
    expect(text).toBe(
      'You are booked for Massage Subject: forged at Lisboa, on 2027-04-05 at 09:00 (Europe/Lisbon).',
    );
  });

  it.each(unsafeNames)('removes from a name %s', (_what, service, shown) => {
    expect(nameInText(service)).toBe(`You are booked for ${shown}`);
  });

  it('keeps ordinary names as they are', () => {
    for (const service of ['Pilates 2.0', 'Dr. José Conceição', 'Reabilitação (30 min.)']) {
      expect(nameInText(service)).toBe(`You are booked for ${service}`);
    }
  });
});
