import { applyDecorators } from '@nestjs/common';
import { ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { ApiProblems, invalidRequest, unauthenticated, type ProblemExample } from '../../shared/openapi/api-problems.js';

const session = {
  id: '3d2c1b0a-9f8e-4d7c-8b6a-5f4e3d2c1b0a',
  professionalId: '0b7a3c52-8d1e-4a2f-9c3b-7e6d5f4a3b2c',
  serviceId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  capacity: 10,
  seatsAvailable: 4,
  startsAt: '2027-03-29T09:00:00+01:00',
  endsAt: '2027-03-29T09:50:00+01:00',
};

const seat = {
  id: '6f1f6a7e-2b0e-4f6a-9d0a-1f2b3c4d5e6f',
  professionalId: session.professionalId,
  serviceId: session.serviceId,
  clientId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  classSessionId: session.id,
  status: 'confirmed',
  startsAt: session.startsAt,
  endsAt: session.endsAt,
};

const forbidden: ProblemExample = [403, 'FORBIDDEN', 'Forbidden resource'];
const suspended: ProblemExample = [403, 'CLIENT_SUSPENDED', 'New bookings are blocked until 2027-04-02T10:00:00.000Z'];
const noSession: ProblemExample = [404, 'NOT_FOUND', 'Class session not found'];
const enrolled: ProblemExample = [409, 'ALREADY_ENROLLED', 'The client already has a seat in this class'];
const full: ProblemExample = [409, 'CLASS_FULL', 'Every seat of this class is taken or on offer'];
const needsClient: ProblemExample = [400, 'CLIENT_ID_REQUIRED', 'clientId is required when booking for someone else'];

const idempotencyProblems: ProblemExample[] = [
  [400, 'IDEMPOTENCY_KEY_REQUIRED', 'The Idempotency-Key header is required'],
  [400, 'IDEMPOTENCY_KEY_INVALID', 'The Idempotency-Key header must be a UUID'],
  [409, 'IDEMPOTENCY_KEY_IN_USE', 'A request with this idempotency key is still being processed.'],
  [422, 'IDEMPOTENCY_MISMATCH', 'This idempotency key was already used for a different request.'],
];

const keyHeader = { name: 'Idempotency-Key', required: true, schema: { type: 'string', format: 'uuid' } };

export const CreateClassSessionDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Schedule a class of a group service (capacity above 1). Admin only.' }),
    ApiCreatedResponse({ description: 'The class', example: session }),
    ApiProblems(
      invalidRequest,
      unauthenticated,
      forbidden,
      [404, 'NOT_FOUND', 'Group service not found'],
      [409, 'SLOT_TAKEN', 'The professional already has a booking at that time'],
      [422, 'OUTSIDE_SCHEDULE', 'The professional is on time off then'],
      [422, 'OUTSIDE_BOOKING_WINDOW', 'A class must start in the future'],
    ),
  );

export const ListClassSessionsDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Classes that overlap a period of at most 31 days, with their free seats' }),
    ApiOkResponse({ description: 'Classes ordered by start', example: [session] }),
    ApiProblems(invalidRequest, unauthenticated),
  );

export const BookSeatDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Book a seat in a class' }),
    ApiHeader(keyHeader),
    ApiCreatedResponse({ description: 'The booking of the seat', example: seat }),
    ApiProblems(
      invalidRequest,
      needsClient,
      ...idempotencyProblems,
      unauthenticated,
      forbidden,
      suspended,
      noSession,
      enrolled,
      full,
      [422, 'OUTSIDE_BOOKING_WINDOW', 'Book at least 1 hour and at most 60 days ahead'],
    ),
  );

export const JoinWaitlistDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Join the waitlist of a full class' }),
    ApiCreatedResponse({
      description: 'The place in line, 1 being next',
      example: { id: seat.id, classSessionId: session.id, clientId: seat.clientId, position: 1 },
    }),
    ApiProblems(
      invalidRequest,
      needsClient,
      unauthenticated,
      forbidden,
      suspended,
      noSession,
      enrolled,
      [409, 'ALREADY_IN_WAITLIST', 'The client is already on the waitlist of this class'],
      [422, 'CLASS_NOT_FULL', 'The class has a free seat: book it instead'],
      [422, 'CLASS_ALREADY_STARTED', 'The class has already started'],
    ),
  );

export const AcceptOfferDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Take the seat offered to you from the waitlist, within 30 minutes. Clients only.' }),
    ApiHeader(keyHeader),
    ApiCreatedResponse({ description: 'The booking of the seat', example: seat }),
    ApiProblems(
      ...idempotencyProblems,
      unauthenticated,
      forbidden,
      suspended,
      noSession,
      enrolled,
      [409, 'NO_ACTIVE_OFFER', 'No seat is on offer to this client'],
      [422, 'OFFER_EXPIRED', 'The offer ran out and the seat passes to the next in line'],
    ),
  );
