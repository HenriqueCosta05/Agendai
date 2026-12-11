import { z } from 'zod';
import { instant } from '../../shared/time/date-range.schema.js';

const MAX_LIST_RANGE_MS = 31 * 24 * 60 * 60 * 1000;

// Lower-cased as PostgreSQL writes them, so comparing ids and keying locks on them agrees with the database.
const id = z.uuid().toLowerCase();

export const createBookingSchema = z.object({
  professionalId: id,
  serviceId: id,
  clientId: id.optional(),
  startsAt: instant,
});

export const rescheduleBookingSchema = z.object({ startsAt: instant });

export const attendanceSchema = z.object({ status: z.enum(['completed', 'no_show']) });

// Offset paging: simple, though a booking made or moved between two pages can shift an item across them.
const limit = z.coerce.number().int().min(1).max(100).default(50);
const offset = z.coerce.number().int().min(0).max(10_000).default(0);

export const listBookingsSchema = z
  .object({ from: instant, to: instant, limit, offset })
  .refine((range) => Date.parse(range.from) < Date.parse(range.to), { message: '"to" must be after "from"', path: ['to'] })
  .refine((range) => Date.parse(range.to) - Date.parse(range.from) <= MAX_LIST_RANGE_MS, {
    message: 'The range can cover at most 31 days',
    path: ['to'],
  });

export type CreateBookingDto = z.infer<typeof createBookingSchema>;
export type RescheduleBookingDto = z.infer<typeof rescheduleBookingSchema>;
export type AttendanceDto = z.infer<typeof attendanceSchema>;
export type ListBookingsQuery = z.infer<typeof listBookingsSchema>;
