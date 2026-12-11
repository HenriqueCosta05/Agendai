import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IdempotentByUser } from '../../shared/idempotency/idempotent-by-user.decorator.js';
import { AccessPolicy } from '../auth/access.policy.js';
import { listBookingsSchema, type ListBookingsQuery } from '../bookings/bookings.schemas.js';
import { resolveClientId } from '../users/booked-client.js';
import type { User } from '../users/user.js';
import * as docs from './class-sessions.docs.js';
import { createClassSessionSchema, seatSchema, type CreateClassSessionDto, type SeatDto } from './class-sessions.schemas.js';
import { ClassSessionsService } from './class-sessions.service.js';
import { EnrollmentService } from './enrollment.service.js';
import { WaitlistService } from './waitlist.service.js';

const sessionId = new ParseUUIDPipe();

@ApiTags('class-sessions')
@ApiBearerAuth()
@Controller('class-sessions')
export class ClassSessionsController {
  constructor(
    private readonly sessions: ClassSessionsService,
    private readonly enrollment: EnrollmentService,
    private readonly waitlist: WaitlistService,
  ) {}

  @Post()
  @Can(AccessPolicy, 'manage')
  @docs.CreateClassSessionDocs()
  create(@CurrentUser() user: User, @Body({ schema: createClassSessionSchema }) body: CreateClassSessionDto) {
    return this.sessions.create(user.tenantId, body);
  }

  @Get()
  @Can(AccessPolicy, 'read')
  @docs.ListClassSessionsDocs()
  list(@CurrentUser() user: User, @Query({ schema: listBookingsSchema }) { from, to, ...page }: ListBookingsQuery) {
    return this.sessions.list(user.tenantId, { start: new Date(from), end: new Date(to) }, page);
  }

  @Post(':id/bookings')
  @Can(AccessPolicy, 'book')
  @IdempotentByUser()
  @docs.BookSeatDocs()
  book(
    @CurrentUser() user: User,
    @Param('id', sessionId) id: string,
    @Headers('idempotency-key') idempotencyKey: string,
    @Body({ schema: seatSchema }) body: SeatDto,
  ) {
    const clientId = resolveClientId(user, body.clientId);
    return this.enrollment.book({ tenantId: user.tenantId, sessionId: id.toLowerCase(), clientId, idempotencyKey });
  }

  @Post(':id/waitlist')
  @Can(AccessPolicy, 'book')
  @docs.JoinWaitlistDocs()
  join(@CurrentUser() user: User, @Param('id', sessionId) id: string, @Body({ schema: seatSchema }) body: SeatDto) {
    const clientId = resolveClientId(user, body.clientId);
    return this.waitlist.join({ tenantId: user.tenantId, sessionId: id.toLowerCase(), clientId });
  }

  @Post(':id/waitlist/accept')
  @Can(AccessPolicy, 'acceptOffer')
  @IdempotentByUser()
  @docs.AcceptOfferDocs()
  accept(
    @CurrentUser() user: User,
    @Param('id', sessionId) id: string,
    @Headers('idempotency-key') idempotencyKey: string,
  ) {
    const seat = { tenantId: user.tenantId, sessionId: id.toLowerCase(), clientId: user.id };
    return this.enrollment.accept({ ...seat, idempotencyKey });
  }
}
