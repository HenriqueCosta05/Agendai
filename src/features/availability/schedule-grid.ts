import type { Executor } from '../../shared/database/transaction.js';
import { localDateOf } from '../../shared/time/calendar.js';
import { calculateAvailability } from './availability.calculator.js';
import { findTimeOff, findWindows, localSpan } from './availability.queries.js';

export interface GridCandidate {
  tenantId: string;
  professionalId: string;
  timeZone: string;
  startsAt: Date;
  durationMin: number;
  bufferMin: number;
}

/** Whether the schedule offers this start outside time off. Bookings are left to the exclusion constraint. */
export const isOnScheduleGrid = async (db: Executor, candidate: GridCandidate): Promise<boolean> => {
  const { tenantId, professionalId, timeZone, startsAt, durationMin, bufferMin } = candidate;
  const date = localDateOf(startsAt, timeZone);
  const own = { tenantId, ids: [professionalId] };
  // One query after the other: a transaction has a single connection.
  const windows = await findWindows(db, own);
  const busy = await findTimeOff(db, own, localSpan(date, date, timeZone));
  const service = { id: 'candidate', name: 'candidate', durationMin, bufferMin };
  const [grid] = calculateAvailability({ timeZone, from: date, to: date, services: [service], windows, busy });
  return grid.slots.some((slot) => slot.startsAt.getTime() === startsAt.getTime());
};
