import type { NewEvent } from './outbox.js';

export const OFFERED = 'waitlist.offered';
export const OFFER_EXPIRES = 'waitlist.expire';

export interface Offer {
  tenantId: string;
  sessionId: string;
  entryId: string;
  offeredAt: Date;
  expiresAt: Date;
}

/** Tell the client now, and look again when the offer runs out. */
export const offerEvents = ({ tenantId, sessionId, entryId, offeredAt, expiresAt }: Offer): NewEvent[] => {
  const event = { tenantId, aggregateId: entryId, payload: { sessionId, entryId } };
  return [
    { ...event, type: OFFERED, dueAt: offeredAt },
    { ...event, type: OFFER_EXPIRES, dueAt: expiresAt },
  ];
};
