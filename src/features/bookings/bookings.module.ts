import { Module } from '@nestjs/common';
import { AbsencesModule } from '../absences/suspensions.js';
import { ClassesModule } from '../classes/classes.module.js';
import { AttendanceService } from './attendance.service.js';
import { BookingOutcomesController } from './booking-outcomes.controller.js';
import { CancelBookingService } from './cancel-booking.service.js';
import { BookingLookups } from './booking.lookups.js';
import { BookingsQueryService } from './bookings-query.service.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsRepository } from './bookings.repository.js';
import { CreateBookingService } from './create-booking.service.js';
import { RescheduleBookingService } from './reschedule-booking.service.js';

@Module({
  imports: [AbsencesModule, ClassesModule],
  controllers: [BookingsController, BookingOutcomesController],
  providers: [
    BookingsRepository,
    BookingLookups,
    BookingsQueryService,
    CreateBookingService,
    RescheduleBookingService,
    CancelBookingService,
    AttendanceService,
  ],
})
export class BookingsModule {}
