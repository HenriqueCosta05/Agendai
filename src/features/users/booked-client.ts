import { problem } from '../../shared/errors/problem.js';
import type { User } from './user.js';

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
