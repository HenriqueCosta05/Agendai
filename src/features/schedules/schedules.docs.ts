import { applyDecorators } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { ApiProblems, invalidRequest, unauthenticated, type ProblemExample } from '../../shared/openapi/api-problems.js';

const week = { windows: [{ weekday: 1, startTime: '09:00', endTime: '12:00' }] };

const period = {
  id: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
  startsAt: '2027-04-05T09:00:00+01:00',
  endsAt: '2027-04-09T18:00:00+01:00',
};

const forbidden: ProblemExample = [403, 'FORBIDDEN', 'Forbidden resource'];
const noProfessional: ProblemExample = [404, 'NOT_FOUND', 'Professional not found'];
const problems = [invalidRequest, unauthenticated, forbidden, noProfessional];

export const GetScheduleDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'The weekly working windows, for an admin or the professional themself' }),
    ApiOkResponse({ description: 'Windows in the local time of the unit. Weekday 0 is Sunday.', example: week }),
    ApiProblems(...problems),
  );

export const ReplaceScheduleDocs = () =>
  applyDecorators(
    ApiOperation({
      summary: 'Replace the whole week (admin)',
      description: 'An empty list removes every window. Bookings already made are not cancelled.',
    }),
    ApiOkResponse({ description: 'The new week', example: week }),
    ApiProblems(...problems),
  );

export const ListTimeOffDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Time off that ends after "from" (now by default), for an admin or the professional' }),
    ApiOkResponse({ description: 'Periods ordered by start', example: [period] }),
    ApiProblems(...problems),
  );

export const CreateTimeOffDocs = () =>
  applyDecorators(
    ApiOperation({
      summary: 'Block a period (admin)',
      description: 'Bookings and classes inside it are not cancelled: their ids are returned.',
    }),
    ApiCreatedResponse({
      description: 'The time off and what it overlaps',
      example: { ...period, overlappingBookingIds: [], overlappingClassSessionIds: [] },
    }),
    ApiProblems(...problems),
  );

export const RemoveTimeOffDocs = () =>
  applyDecorators(
    ApiOperation({ summary: 'Remove a period of time off (admin)' }),
    ApiNoContentResponse({ description: 'Removed' }),
    ApiProblems(...problems, [404, 'NOT_FOUND', 'Time off not found']),
  );
