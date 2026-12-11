import { toZonedIso } from '../../shared/time/calendar.js';
import { freeSeats, type ClassSession } from './class-sessions.repository.js';

const times = ({ startsAt, blockedUntil, bufferMin, timeZone }: ClassSession) => ({
  startsAt: toZonedIso(startsAt, timeZone),
  endsAt: toZonedIso(new Date(blockedUntil.getTime() - bufferMin * 60_000), timeZone),
});

export const toClassSessionView = (session: ClassSession) => ({
  id: session.id,
  professionalId: session.professionalId,
  serviceId: session.serviceId,
  capacity: session.capacity,
  seatsAvailable: freeSeats(session),
  ...times(session),
});

/** A seat is a booking, shown with the same fields. */
export const toSeatView = (session: ClassSession, bookingId: string, clientId: string) => ({
  id: bookingId,
  professionalId: session.professionalId,
  serviceId: session.serviceId,
  clientId,
  classSessionId: session.id,
  status: 'confirmed' as const,
  ...times(session),
});
