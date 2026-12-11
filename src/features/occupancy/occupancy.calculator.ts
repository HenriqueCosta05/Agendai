import { listDates, weekdayOf, zonedToInstant } from '../../shared/time/calendar.js';
import type { BusyPeriod, WeeklyWindow } from '../availability/availability.calculator.js';
import { coveredLength, lengthOf, merge, subtract, type Interval } from './intervals.js';

const MINUTE_MS = 60_000;

export interface UnitPeriod {
  timeZone: string;
  from: string;
  to: string;
  professionalIds: string[];
  windows: WeeklyWindow[];
  timeOff: BusyPeriod[];
  /** Bookings and classes that took the professional's time. */
  busy: BusyPeriod[];
}

export interface Outcomes {
  attended: number;
  absences: number;
}

const own = (periods: BusyPeriod[], professionalId: string): Interval[] =>
  merge(
    periods
      .filter((period) => period.professionalId === professionalId)
      .map((period) => [period.start.getTime(), period.end.getTime()] as const),
  );

// The weekly grid is in local time, so each date is converted on its own: a day can be an hour longer or shorter.
const workingTime = ({ timeZone, from, to, windows }: UnitPeriod, professionalId: string): Interval[] => {
  const mine = windows.filter((window) => window.professionalId === professionalId);
  const onDate = (date: string) =>
    mine
      .filter((window) => window.weekday === weekdayOf(date))
      .map(({ startTime, endTime }) => {
        const start = zonedToInstant(date, startTime, timeZone).getTime();
        return [start, zonedToInstant(date, endTime, timeZone).getTime()] as const;
      });
  return merge(listDates(from, to).flatMap(onDate));
};

const ratio = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 10_000) / 10_000);

// Time worked outside the grid, such as a class added after hours, is neither available nor occupied.
export const occupancyOf = (period: UnitPeriod, { attended, absences }: Outcomes) => {
  let available = 0;
  let occupied = 0;
  for (const professionalId of period.professionalIds) {
    const open = subtract(workingTime(period, professionalId), own(period.timeOff, professionalId));
    available += lengthOf(open);
    occupied += coveredLength(open, own(period.busy, professionalId));
  }
  return {
    availableMinutes: Math.round(available / MINUTE_MS),
    occupiedMinutes: Math.round(occupied / MINUTE_MS),
    occupancyRate: ratio(occupied, available),
    attended,
    absences,
    noShowRate: ratio(absences, attended + absences),
  };
};
