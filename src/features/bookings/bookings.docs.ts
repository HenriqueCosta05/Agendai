import { applyDecorators } from '@nestjs/common';
import { ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { ApiProblems, invalidRequest, unauthenticated, type ProblemExample } from '../../shared/openapi/api-problems.js';

const booking = {
  id: '6f1f6a7e-2b0e-4f6a-9d0a-1f2b3c4d5e6f',
  professionalId: '0b7a3c52-8d1e-4a2f-9c3b-7e6d5f4a3b2c',
  serviceId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  clientId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  classSessionId: null,
  status: 'confirmed',
  paymentStatus: null,
  startsAt: '2027-03-29T09:00:00+01:00',
  endsAt: '2027-03-29T09:50:00+01:00',
};

const forbidden: ProblemExample = [403, 'FORBIDDEN', 'A client can only book for themself'];
const notFound: ProblemExample = [404, 'NOT_FOUND', 'Booking not found'];
const slotTaken: ProblemExample = [409, 'SLOT_TAKEN', 'The professional already has a booking at that time'];
const window: ProblemExample = [422, 'OUTSIDE_BOOKING_WINDOW', 'Book at least 1 hour and at most 60 days ahead'];
const schedule: ProblemExample = [422, 'OUTSIDE_SCHEDULE', "The start is not a time the professional's schedule offers"];
const badId: ProblemExample = [400, 'BAD_REQUEST', 'Validation failed (uuid is expected)'];

const createProblems: ProblemExample[] = [
  invalidRequest,
  [400, 'BAD_REQUEST', 'The body is not valid JSON'],
  [400, 'CLIENT_ID_REQUIRED', 'clientId is required when booking for someone else'],
  [400, 'IDEMPOTENCY_KEY_REQUIRED', 'The Idempotency-Key header is required'],
  [400, 'IDEMPOTENCY_KEY_INVALID', 'The Idempotency-Key header must be a UUID'],
  unauthenticated,
  forbidden,
  [403, 'CLIENT_SUSPENDED', 'New bookings are blocked until 2027-04-02T10:00:00.000Z'],
  [404, 'NOT_FOUND', 'Professional not found'],
  slotTaken,
  [409, 'IDEMPOTENCY_KEY_IN_USE', 'A request with this idempotency key is still being processed.'],
  window,
  schedule,
  [422, 'IDEMPOTENCY_MISMATCH', 'This idempotency key was already used for a different request.'],
];

export const CreateBookingDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Book a time. Retrying with the same key returns the same outcome for 24 hours.' }),
    ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string', format: 'uuid' } }),
    ApiCreatedResponse({ description: 'The confirmed booking', example: booking }),
    ApiProblems(...createProblems),
  );

export const RescheduleBookingDocs = () =>
  applyDecorators(
    ApiOperation({
      summary: 'Move an upcoming booking, keeping its length',
      description: 'A client needs the current start to be 12 hours or more away. An admin has no such limit.',
    }),
    ApiOkResponse({ description: 'The booking at its new time', example: booking }),
    ApiProblems(
      invalidRequest,
      badId,
      unauthenticated,
      [403, 'FORBIDDEN', 'Forbidden resource'],
      notFound,
      slotTaken,
      [409, 'BOOKING_NOT_RESCHEDULABLE', 'A client can only reschedule at least 12 hours before the start'],
      window,
      schedule,
    ),
  );

const forbiddenRole: ProblemExample = [403, 'FORBIDDEN', 'Forbidden resource'];

export const CancelBookingDocs = () =>
  applyDecorators(
    ApiOperation({
      summary: 'Cancel an upcoming booking. A client cancelling less than 12 hours ahead is recorded as late_cancel.',
      description: 'Cancelling a cancelled booking answers with it unchanged.',
    }),
    ApiOkResponse({ description: 'The cancelled booking', example: { ...booking, status: 'late_cancel' } }),
    ApiProblems(
      badId,
      unauthenticated,
      forbiddenRole,
      notFound,
      [409, 'BOOKING_NOT_CANCELLABLE', 'Only an upcoming, active booking can be cancelled'],
    ),
  );

export const AttendanceDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Record attendance or absence, by the professional of the booking, after it starts' }),
    ApiOkResponse({ description: 'The booking', example: { ...booking, status: 'no_show' } }),
    ApiProblems(
      invalidRequest,
      badId,
      unauthenticated,
      [403, 'FORBIDDEN', 'Only the professional of the booking records attendance'],
      notFound,
      [409, 'BOOKING_NOT_MARKABLE', 'Attendance cannot be recorded on a cancelled booking or one without a service'],
      [422, 'ATTENDANCE_TOO_EARLY', 'Attendance can be recorded only after the booking starts'],
    ),
  );

export const ListBookingsDocs = () =>
  applyDecorators(
    ApiOperation({
      summary: 'Bookings that overlap a period of at most 31 days, as the caller may see them',
      description: 'Pages with limit (50 by default, 100 at most) and offset. A page shorter than limit is the last.',
    }),
    ApiOkResponse({ description: 'Bookings ordered by start', example: [booking] }),
    ApiProblems(invalidRequest, unauthenticated),
  );

export const GetBookingDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'One booking the caller may see' }),
    ApiOkResponse({ description: 'The booking', example: booking }),
    ApiProblems(badId, unauthenticated, notFound),
  );
