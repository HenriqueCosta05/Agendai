import { toZonedIso } from '../../shared/time/calendar.js';
import type { bookingStatus } from '../../shared/database/schema.js';

export type BookingStatus = (typeof bookingStatus.enumValues)[number];

export interface BookingRecord {
  id: string;
  professionalId: string;
  serviceId: string | null;
  clientId: string;
  /** Set on a seat of a group class. */
  classSessionId: string | null;
  status: BookingStatus;
  bufferMin: number;
  startsAt: Date;
  /** End of the service plus its buffer: the upper bound of the stored period. */
  blockedUntil: Date;
  timeZone: string;
}

export interface BookingView {
  id: string;
  professionalId: string;
  serviceId: string | null;
  clientId: string;
  classSessionId: string | null;
  status: BookingStatus;
  startsAt: string;
  endsAt: string;
}

export const toBookingView = (record: BookingRecord): BookingView => ({
  id: record.id,
  professionalId: record.professionalId,
  serviceId: record.serviceId,
  clientId: record.clientId,
  classSessionId: record.classSessionId,
  status: record.status,
  startsAt: toZonedIso(record.startsAt, record.timeZone),
  endsAt: toZonedIso(new Date(record.blockedUntil.getTime() - record.bufferMin * 60_000), record.timeZone),
});
