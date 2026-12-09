import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IdempotentByUser } from '../../shared/idempotency/idempotent-by-user.decorator.js';
import { AccessPolicy } from '../auth/access.policy.js';
import type { User } from '../users/user.js';
import { BookingsQueryService } from './bookings-query.service.js';
import { CreateBookingDocs, GetBookingDocs, ListBookingsDocs, RescheduleBookingDocs } from './bookings.docs.js';
import {
  createBookingSchema,
  listBookingsSchema,
  rescheduleBookingSchema,
  type CreateBookingDto,
  type ListBookingsQuery,
  type RescheduleBookingDto,
} from './bookings.schemas.js';
import { CreateBookingService } from './create-booking.service.js';
import { RescheduleBookingService } from './reschedule-booking.service.js';

@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(
    private readonly queries: BookingsQueryService,
    private readonly creation: CreateBookingService,
    private readonly rescheduling: RescheduleBookingService,
  ) {}

  @Post()
  @Can(AccessPolicy, 'book')
  @IdempotentByUser()
  @CreateBookingDocs()
  create(
    @CurrentUser() user: User,
    @Headers('idempotency-key') key: string,
    @Body({ schema: createBookingSchema }) body: CreateBookingDto,
  ) {
    return this.creation.create(user, body, key);
  }

  @Patch(':id/reschedule')
  @Can(AccessPolicy, 'book')
  @RescheduleBookingDocs()
  reschedule(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: rescheduleBookingSchema }) body: RescheduleBookingDto,
  ) {
    return this.rescheduling.reschedule(user, id, new Date(body.startsAt));
  }

  @Get()
  @Can(AccessPolicy, 'read')
  @ListBookingsDocs()
  list(@CurrentUser() user: User, @Query({ schema: listBookingsSchema }) query: ListBookingsQuery) {
    return this.queries.list(user, query);
  }

  @Get(':id')
  @Can(AccessPolicy, 'read')
  @GetBookingDocs()
  get(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.queries.get(user, id);
  }
}
