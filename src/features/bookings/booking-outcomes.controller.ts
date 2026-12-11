import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessPolicy } from '../auth/access.policy.js';
import type { User } from '../users/user.js';
import { AttendanceService } from './attendance.service.js';
import { AttendanceDocs, CancelBookingDocs } from './bookings.docs.js';
import { attendanceSchema, type AttendanceDto } from './bookings.schemas.js';
import { CancelBookingService } from './cancel-booking.service.js';

/** How a booking ends: cancelled, attended or missed. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingOutcomesController {
  constructor(
    private readonly cancellation: CancelBookingService,
    private readonly attendance: AttendanceService,
  ) {}

  @Post(':id/cancel')
  @HttpCode(200)
  @Can(AccessPolicy, 'book')
  @CancelBookingDocs()
  cancel(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.cancellation.cancel(user, id);
  }

  @Patch(':id/attendance')
  @Can(AccessPolicy, 'attend')
  @AttendanceDocs()
  markAttendance(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: attendanceSchema }) body: AttendanceDto,
  ) {
    return this.attendance.mark(user, id, body.status);
  }
}
