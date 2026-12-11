import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { ApiProblems, invalidRequest, unauthenticated } from '../../shared/openapi/api-problems.js';

const example = {
  from: '2027-04-05',
  to: '2027-04-06',
  units: [
    {
      unitId: '0b7a3c52-8d1e-4a2f-9c3b-7e6d5f4a3b2c',
      unitName: 'Pinheiros',
      timeZone: 'America/Sao_Paulo',
      availableMinutes: 300,
      occupiedMinutes: 180,
      occupancyRate: 0.6,
      attended: 1,
      absences: 2,
      noShowRate: 0.6667,
    },
  ],
};

export const ApiOccupancy = () =>
  applyDecorators(
    ApiBearerAuth(),
    ApiOperation({ summary: 'Occupancy and absence rate of each unit over local dates (admin)' }),
    ApiQuery({ name: 'unitId', required: false }),
    ApiQuery({ name: 'from', example: '2027-04-05' }),
    ApiQuery({ name: 'to', example: '2027-04-06', description: 'Included. At most 31 days from `from`.' }),
    ApiOkResponse({ description: 'One entry per unit. A rate is null when there is nothing to divide by.', example }),
    ApiProblems(
      invalidRequest,
      unauthenticated,
      [403, 'FORBIDDEN', 'Forbidden resource'],
      [404, 'NOT_FOUND', 'Unit not found'],
    ),
  );
