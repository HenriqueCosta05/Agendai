import { activeBookingStatuses } from '../../shared/database/ranges.js';
import { problem } from '../../shared/errors/problem.js';
import { isWithinBookingWindow, MIN_NOTICE_MS } from '../../shared/time/booking-window.js';
import type { User } from '../users/user.js';
import type { BookingRecord } from './booking.view.js';

/** The client a booking is for: a client books for themself, an admin names one. */
export const resolveClientId = (user: User, requested?: string): string => {
  if (user.role === 'client') {
    if (requested && requested !== user.id) {
      throw problem(403, 'FORBIDDEN', 'A client can only book for themself');
    }
    return user.id;
  }
  if (!requested) {
    throw problem(400, 'CLIENT_ID_REQUIRED', 'clientId is required when booking for someone else');
  }
  return requested;
};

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
  if (role !== 'admin' && booking.startsAt.getTime() - now.getTime() < MIN_NOTICE_MS) {
    throw notReschedulable('A client can only reschedule at least 1 hour before the start');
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
