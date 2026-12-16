export const OUTBOX_QUEUE = 'outbox';
export const DEAD_QUEUE = 'outbox.dead';

export interface DeliveryJob {
  eventId: string;
  tenantId: string;
  traceParent?: string | null;
}

// 1 attempt and 4 retries, waiting about 1, 2, 4 and 8 minutes. A job a dead worker held returns after 2 minutes.
export const OUTBOX_QUEUE_OPTIONS = {
  retryLimit: 4,
  retryDelay: 60,
  retryBackoff: true,
  expireInSeconds: 120,
  deadLetter: DEAD_QUEUE,
};
