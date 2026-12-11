import { activeBookingStatuses } from '../../shared/database/ranges.js';
import { problem } from '../../shared/errors/problem.js';
import { isWithinBookingWindow } from '../../shared/time/booking-window.js';
import { isFreeCancellation } from '../absences/absence.rules.js';
import type { User } from '../users/user.js';
import type { BookingRecord } from './booking.view.js';

export { resolveClientId } from '../users/booked-client.js';

export const assertWithinWindow = (startsAt: Date, now: Date) => {
  if (!isWithinBookingWindow(startsAt, now)) {
    throw problem(422, 'OUTSIDE_BOOKING_WINDOW', 'Book at least 1 hour and at most 60 days ahead');
  }
};

export const outsideSchedule = () =>
  problem(422, 'OUTSIDE_SCHEDULE', "The start is not a time the professional's schedule offers");

export const slotTaken = () => problem(409, 'SLOT_TAKEN', 'The professional already has a booking at that time');

const isActive = (status: BookingRecord['status']) => (activeBookingStatuses as readonly string[]).includes(status);

const notReschedulable = (reason: string) => problem(409, 'BOOKING_NOT_RESCHEDULABLE', reason);

// A booking from before services were recorded can only be cancelled: the database refuses other changes.
export const assertReschedulable = (booking: BookingRecord, now: Date, role: User['role']) => {
  if (!isActive(booking.status) || booking.startsAt <= now || !booking.serviceId) {
    throw notReschedulable('Only an upcoming, active booking can be rescheduled');
  }
  // The class sets the time of a seat.
  if (booking.classSessionId) {
    throw notReschedulable('A seat in a class cannot be rescheduled: cancel it and book another class');
  }
  // The limit of free cancellation, or a late booking could be moved far away and then cancelled free.
  if (role !== 'admin' && !isFreeCancellation(booking.startsAt, now)) {
    throw notReschedulable('A client can only reschedule at least 12 hours before the start');
  }
};

export const isCancelled = (status: BookingRecord['status']) => status === 'cancelled' || status === 'late_cancel';

export const assertCancellable = (booking: BookingRecord, now: Date) => {
  if (!isActive(booking.status) || booking.startsAt <= now) {
    throw problem(409, 'BOOKING_NOT_CANCELLABLE', 'Only an upcoming, active booking can be cancelled');
  }
};

const notMarkable = () =>
  problem(409, 'BOOKING_NOT_MARKABLE', 'Attendance cannot be recorded on a cancelled booking or one without a service');

// From the start of the booking on. Marking again corrects the record.
export const assertMarkable = (booking: BookingRecord, now: Date) => {
  if (isCancelled(booking.status) || !booking.serviceId) {
    throw notMarkable();
  }
  if (now < booking.startsAt) {
    throw problem(422, 'ATTENDANCE_TOO_EARLY', 'Attendance can be recorded only after the booking starts');
  }
};

export const serviceMinutes = (booking: BookingRecord) =>
  (booking.blockedUntil.getTime() - booking.startsAt.getTime()) / 60_000 - booking.bufferMin;
