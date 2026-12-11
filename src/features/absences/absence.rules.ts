const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const FREE_CANCELLATION_MS = 12 * HOUR_MS;
export const ABSENCE_WINDOW_MS = 30 * DAY_MS;
export const SUSPENSION_MS = 7 * DAY_MS;
const ABSENCES_TO_SUSPEND = 3;

/** Free up to 12 hours before the start, that instant included. Later it counts as an absence. */
export const isFreeCancellation = (startsAt: Date, now: Date) =>
  startsAt.getTime() - now.getTime() >= FREE_CANCELLATION_MS;

export interface Absence {
  /** When the client was absent: the late cancellation, or the start of the missed booking. */
  at: Date;
  recordedAt: Date;
}

// Three in 30 days, as of the moment one of them was recorded.
const completesThree = (absences: Absence[], last: Absence) => {
  const since = last.recordedAt.getTime() - ABSENCE_WINDOW_MS;
  const counted = absences.filter((one) => one.recordedAt <= last.recordedAt && one.at.getTime() >= since);
  return counted.length >= ABSENCES_TO_SUSPEND;
};

/** When the block in force at `now` ends, or nothing if the client may book. */
export const suspensionEnd = (absences: Absence[], now: Date): Date | undefined => {
  const ends = absences
    .filter((absence) => completesThree(absences, absence))
    .map((absence) => absence.recordedAt.getTime() + SUSPENSION_MS)
    .filter((end) => end > now.getTime());
  return ends.length > 0 ? new Date(Math.max(...ends)) : undefined;
};
