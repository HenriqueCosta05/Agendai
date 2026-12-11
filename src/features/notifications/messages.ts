import { toZonedIso } from '../../shared/time/calendar.js';

export interface Occasion {
  service: string;
  unit: string;
  startsAt: Date;
  timeZone: string;
}

const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const LINE_BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;
const LINKS = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:)\S*/giu;
// A dot between a word and what could be a top-level domain: mail clients turn that into a link.
const DOMAIN_DOT = /(?<=[\p{L}\p{N}-])[.。](?=\p{L}{2})/gu;

// Names are written by whoever runs the tenant, and sign-up is open: they must not carry lines or links.
const plain = (value: string) =>
  value
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(LINE_BREAKS, ' ')
    .replace(LINKS, '[link removed]')
    .replace(DOMAIN_DOT, '. ')
    .trim();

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
