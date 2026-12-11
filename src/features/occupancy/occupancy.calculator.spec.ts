import { describe, expect, it } from 'vitest';
import { coveredLength, merge, subtract } from './intervals.js';
import { occupancyOf, type UnitPeriod } from './occupancy.calculator.js';

const at = (iso: string) => new Date(iso);
const busy = (start: string, end: string) => ({ professionalId: 'p', start: at(start), end: at(end) });

// Lisbon moves from UTC+0 to UTC+1 on 2027-03-28, a Sunday.
const sunday: UnitPeriod = {
  timeZone: 'Europe/Lisbon',
  from: '2027-03-28',
  to: '2027-03-28',
  professionalIds: ['p'],
  windows: [{ professionalId: 'p', weekday: 0, startTime: '00:00', endTime: '04:00' }],
  timeOff: [],
  busy: [],
};

const none = { attended: 0, absences: 0 };

describe('intervals', () => {
  it('merges what overlaps or touches, and removes holes', () => {
    expect(merge([[5, 8], [1, 3], [3, 4], [6, 7]])).toEqual([[1, 4], [5, 8]]);
    expect(subtract([[0, 10]], [[2, 3], [9, 12]])).toEqual([[0, 2], [3, 9]]);
    expect(coveredLength([[0, 10]], [[-5, 2], [8, 20]])).toBe(4);
  });
});

describe('occupancyOf', () => {
  it('counts the real length of the day the clocks move', () => {
    expect(occupancyOf(sunday, none)).toMatchObject({ availableMinutes: 180, occupiedMinutes: 0, occupancyRate: 0 });
  });

  it('counts a busy time once, and only inside the open grid', () => {
    const period = {
      ...sunday,
      timeOff: [busy('2027-03-28T02:00:00Z', '2027-03-28T03:00:00Z')],
      busy: [
        busy('2027-03-28T00:00:00Z', '2027-03-28T01:00:00Z'),
        busy('2027-03-28T00:30:00Z', '2027-03-28T01:00:00Z'),
        busy('2027-03-28T02:00:00Z', '2027-03-28T05:00:00Z'),
      ],
    };

    expect(occupancyOf(period, none)).toMatchObject({ availableMinutes: 120, occupiedMinutes: 60, occupancyRate: 0.5 });
  });

  it('has no rate when there is nothing to divide by', () => {
    const result = occupancyOf({ ...sunday, windows: [] }, none);

    expect(result).toMatchObject({ occupancyRate: null, noShowRate: null });
  });

  it('divides the absences by every booking with a known outcome', () => {
    expect(occupancyOf(sunday, { attended: 1, absences: 2 }).noShowRate).toBe(0.6667);
  });
});
