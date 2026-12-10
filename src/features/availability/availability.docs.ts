import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiProblems, invalidRequest, unauthenticated } from '../../shared/openapi/api-problems.js';

const example = [
  {
    serviceId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    serviceName: 'Massage',
    durationMin: 50,
    bufferMin: 10,
    slots: [
      {
        professionalId: '0b7a3c52-8d1e-4a2f-9c3b-7e6d5f4a3b2c',
        startsAt: '2027-03-29T09:00:00+01:00',
        endsAt: '2027-03-29T09:50:00+01:00',
      },
    ],
  },
];

export const AvailabilityDocs = () =>
  applyDecorators(
    ApiTags('availability'),
    ApiBearerAuth(),
    ApiOperation({ summary: 'Free times per service, bookable from 1 hour to 60 days ahead' }),
    ApiOkResponse({ description: "Slots with the unit's offset", example }),
    ApiProblems(invalidRequest, [400, 'BAD_REQUEST', 'Validation failed (uuid is expected)'], unauthenticated, [
      404,
      'NOT_FOUND',
      'Unit not found',
    ]),
  );
