import { z } from 'zod';
import {
  calendarDate,
  isOrderedRange,
  isShortRange,
  orderedRangeIssue,
  shortRangeIssue,
} from '../../shared/time/date-range.schema.js';

export const availabilityQuerySchema = z
  .object({ from: calendarDate, to: calendarDate, serviceId: z.uuid().optional() })
  .refine(isOrderedRange, orderedRangeIssue)
  .refine(isShortRange, shortRangeIssue);
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;
