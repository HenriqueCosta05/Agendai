import { z } from 'zod';

const MAX_LIST_RANGE_MS = 31 * 24 * 60 * 60 * 1000;

// An instant without an offset is ambiguous, so it is refused.
const instant = z.iso.datetime({ offset: true });

export const createBookingSchema = z.object({
  professionalId: z.uuid(),
  serviceId: z.uuid(),
  clientId: z.uuid().optional(),
  startsAt: instant,
});

export const rescheduleBookingSchema = z.object({ startsAt: instant });

export const listBookingsSchema = z
  .object({ from: instant, to: instant })
  .refine((range) => Date.parse(range.from) < Date.parse(range.to), { message: '"to" must be after "from"', path: ['to'] })
  .refine((range) => Date.parse(range.to) - Date.parse(range.from) <= MAX_LIST_RANGE_MS, {
    message: 'The range can cover at most 31 days',
    path: ['to'],
  });

export type CreateBookingDto = z.infer<typeof createBookingSchema>;
export type RescheduleBookingDto = z.infer<typeof rescheduleBookingSchema>;
export type ListBookingsQuery = z.infer<typeof listBookingsSchema>;
