import { z } from 'zod';
import {
  calendarDate,
  isOrderedRange,
  isShortRange,
  orderedRangeIssue,
  shortRangeIssue,
} from '../../shared/time/date-range.schema.js';

export const occupancyQuerySchema = z
  .object({ unitId: z.uuid().optional(), from: calendarDate, to: calendarDate })
  .refine(isOrderedRange, orderedRangeIssue)
  .refine(isShortRange, shortRangeIssue);
export type OccupancyQuery = z.infer<typeof occupancyQuerySchema>;
