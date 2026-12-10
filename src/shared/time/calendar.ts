const DAY_MS = 24 * 60 * 60 * 1000;

const formatters = new Map<string, Intl.DateTimeFormat>();

const wallClockFormatter = (timeZone: string) => {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
};

const partOf = (parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) =>
  Number(parts.find((part) => part.type === type)?.value);

const readOffset = (instant: number, timeZone: string): number => {
  const parts = wallClockFormatter(timeZone).formatToParts(new Date(instant));
  const wallClock = Date.UTC(
    partOf(parts, 'year'),
    partOf(parts, 'month') - 1,
    partOf(parts, 'day'),
    partOf(parts, 'hour'),
    partOf(parts, 'minute'),
    partOf(parts, 'second'),
  );
  return wallClock - Math.floor(instant / 1000) * 1000;
};

// Zones change offset on quarter hours, and reading it through Intl is too slow to repeat for every slot.
const QUARTER_HOUR_MS = 15 * 60 * 1000;
const MAX_CACHED_OFFSETS = 50_000;
const offsets = new Map<string, number>();

// Milliseconds by which the zone's wall clock is ahead of UTC at this instant.
const zoneOffsetAt = (instant: number, timeZone: string): number => {
  const quarter = Math.floor(instant / QUARTER_HOUR_MS);
  const key = `${timeZone}:${quarter}`;
  let offset = offsets.get(key);
  if (offset === undefined) {
    // Requests choose the dates, so the cache is bounded.
    if (offsets.size >= MAX_CACHED_OFFSETS) {
      offsets.clear();
    }
    offset = readOffset(quarter * QUARTER_HOUR_MS, timeZone);
    offsets.set(key, offset);
  }
  return offset;
};

// RFC 5545 rule for DST: a repeated time is its first occurrence, and a skipped one moves forward by the gap.
/** The instant at which a time zone's wall clock reads `date` (YYYY-MM-DD) and `time` (HH:MM or HH:MM:SS). */
export const zonedToInstant = (date: string, time: string, timeZone: string): Date => {
  const wallClock = Date.parse(`${date}T${time}Z`);
  const earlier = zoneOffsetAt(wallClock - DAY_MS, timeZone);
  const later = zoneOffsetAt(wallClock + DAY_MS, timeZone);
  const isReal = (offset: number) => zoneOffsetAt(wallClock - offset, timeZone) === offset;
  return new Date(wallClock - (isReal(earlier) || !isReal(later) ? earlier : later));
};

const two = (value: number) => String(value).padStart(2, '0');

const offsetLabel = (offsetMs: number) => {
  const minutes = Math.round(Math.abs(offsetMs) / 60_000);
  return `${offsetMs < 0 ? '-' : '+'}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
};

/** ISO 8601 in the zone's wall clock with its offset, to the second: 2027-03-28T09:00:00+01:00. */
export const toZonedIso = (instant: Date, timeZone: string): string => {
  const offset = zoneOffsetAt(instant.getTime(), timeZone);
  const wallClock = new Date(instant.getTime() + offset).toISOString().slice(0, 19);
  return `${wallClock}${offsetLabel(offset)}`;
};

/** The calendar date (YYYY-MM-DD) the zone's wall clock shows at this instant. */
export const localDateOf = (instant: Date, timeZone: string): string => toZonedIso(instant, timeZone).slice(0, 10);

export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string): number =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;

/** Every calendar date from `from` to `to`, both included. */
// Counted, not compared as text: after 9999-12-31 the next date sorts before it and a text loop never ends.
export const listDates = (from: string, to: string): string[] =>
  Array.from({ length: Math.max(0, daysBetween(from, to) + 1) }, (_, day) => addDays(from, day));

/** 0 for Sunday to 6 for Saturday, the same numbering as `schedules.weekday`. */
export const weekdayOf = (date: string): number => new Date(Date.parse(`${date}T00:00:00Z`)).getUTCDay();
