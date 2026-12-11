import { toZonedIso } from '../../shared/time/calendar.js';

export interface Occasion {
  service: string;
  unit: string;
  startsAt: Date;
  timeZone: string;
}

// Names are written by whoever runs the tenant: control characters could forge extra lines in the mail.
const plain = (value: string) => value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();

const when = (instant: Date, timeZone: string) =>
  `${toZonedIso(instant, timeZone).slice(0, 16).replace('T', ' at ')} (${timeZone})`;

const summarize = ({ service, unit, startsAt, timeZone }: Occasion) =>
  `${plain(service)} at ${plain(unit)}, on ${when(startsAt, timeZone)}`;

// Subjects are fixed text, so no stored value reaches a mail header.
export const reminderMessage = (occasion: Occasion) => ({
  subject: 'Reminder of your booking',
  text: `You are booked for ${summarize(occasion)}.`,
});

export const offerMessage = (occasion: Occasion, expiresAt: Date) => ({
  subject: 'A seat is available for you',
  text:
    `A seat opened in ${summarize(occasion)}. ` +
    `Accept it in the app before ${when(expiresAt, occasion.timeZone)}, or it goes to the next person.`,
});
