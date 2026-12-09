import { Logger } from '@nestjs/common';
import { isExclusionViolation } from '../../shared/database/pg-errors.js';
import { currentRequestId } from '../../shared/tracing/request-context.js';
import { slotTaken } from './booking.rules.js';

const logger = new Logger('Bookings');

export interface Attempt {
  tenantId: string;
  professionalId: string;
  startsAt: Date;
}

/** Turns the exclusion constraint's refusal into 409 SLOT_TAKEN and logs it. Other errors pass through. */
export const asConflict = (error: unknown, { tenantId, professionalId, startsAt }: Attempt): never => {
  if (!isExclusionViolation(error)) {
    throw error;
  }
  logger.warn(
    JSON.stringify({
      event: 'booking_conflict',
      request_id: currentRequestId(),
      tenant_id: tenantId,
      professional_id: professionalId,
      starts_at: startsAt.toISOString(),
    }),
  );
  throw slotTaken();
};
