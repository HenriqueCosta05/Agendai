import { z } from 'zod';
import { instant } from '../../shared/time/date-range.schema.js';

const id = z.uuid().toLowerCase();

export const createClassSessionSchema = z.object({ professionalId: id, serviceId: id, startsAt: instant });

// A client sends no body at all; an admin names the client.
export const seatSchema = z.object({ clientId: id.optional() }).prefault({});

export type CreateClassSessionDto = z.infer<typeof createClassSessionSchema>;
export type SeatDto = z.infer<typeof seatSchema>;
