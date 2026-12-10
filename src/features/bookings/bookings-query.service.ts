import { Injectable, NotFoundException } from '@nestjs/common';
import type { User } from '../users/user.js';
import { toBookingView, type BookingView } from './booking.view.js';
import { BookingsRepository } from './bookings.repository.js';
import type { ListBookingsQuery } from './bookings.schemas.js';

@Injectable()
export class BookingsQueryService {
  constructor(private readonly repository: BookingsRepository) {}

  async list(user: User, { from, to, ...page }: ListBookingsQuery): Promise<BookingView[]> {
    const records = await this.repository.listVisible(user, { start: new Date(from), end: new Date(to) }, page);
    return records.map(toBookingView);
  }

  async get(user: User, id: string): Promise<BookingView> {
    const record = await this.repository.findVisible(user, id);
    if (!record) {
      throw new NotFoundException('Booking not found');
    }
    return toBookingView(record);
  }
}
