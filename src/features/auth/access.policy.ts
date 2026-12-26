import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';

@Policy()
export class AccessPolicy {
  read(user: User | null) {
    return user !== null;
  }

  manage(user: User | null) {
    return user?.role === 'admin';
  }

  /** Reading a schedule and time off. The service narrows a professional to their own. */
  readAgenda(user: User | null) {
    return user?.role === 'admin' || user?.role === 'professional';
  }

  /** Creating, rescheduling and cancelling bookings. */
  book(user: User | null) {
    return user?.role === 'admin' || user?.role === 'client';
  }

  /** Accepting a waitlist offer: only the invited client, never someone on their behalf. */
  acceptOffer(user: User | null) {
    return user?.role === 'client';
  }

  /** Recording attendance. The service narrows it to the professional of the booking. */
  attend(user: User | null) {
    return user?.role === 'professional';
  }
}
