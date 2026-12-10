import { Module } from '@nestjs/common';
import { BookingLookups } from './booking.lookups.js';
import { BookingsQueryService } from './bookings-query.service.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsRepository } from './bookings.repository.js';
import { CreateBookingService } from './create-booking.service.js';
import { RescheduleBookingService } from './reschedule-booking.service.js';

@Module({
  controllers: [BookingsController],
  providers: [BookingsRepository, BookingLookups, BookingsQueryService, CreateBookingService, RescheduleBookingService],
})
export class BookingsModule {}
