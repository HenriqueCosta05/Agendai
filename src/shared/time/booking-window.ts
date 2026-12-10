const HOUR_MS = 60 * 60 * 1000;
export const MIN_NOTICE_MS = HOUR_MS;
const MAX_ADVANCE_MS = 60 * 24 * HOUR_MS;

/** A start is bookable from 1 hour to 60 days ahead of `now`, both limits included. */
export const isWithinBookingWindow = (startsAt: Date, now: Date): boolean => {
  const ahead = startsAt.getTime() - now.getTime();
  return ahead >= MIN_NOTICE_MS && ahead <= MAX_ADVANCE_MS;
};
