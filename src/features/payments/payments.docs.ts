import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiHeader, ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { ApiProblems, invalidRequest } from '../../shared/openapi/api-problems.js';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from './webhook-signature.guard.js';

const example = {
  id: 'evt_1001',
  type: 'payment.succeeded',
  tenantId: '3f2b8a6e-1c1d-4a43-9a3e-4f1f0a3a1b10',
  bookingId: '9a1c7f52-6c0e-4a8e-8a2e-0c5b7d2d9e21',
  amountCents: 15000,
};

export const ApiReceivePayment = () =>
  applyDecorators(
    ApiOperation({ summary: 'Receive a payment event, signed by the (simulated) payment provider' }),
    ApiHeader({ name: TIMESTAMP_HEADER, required: true, description: 'Unix time in seconds, at most 5 minutes off' }),
    ApiHeader({ name: SIGNATURE_HEADER, required: true, description: 'sha256= and HMAC-SHA256 of <timestamp>.<body>' }),
    ApiBody({ schema: { example } }),
    ApiOkResponse({ description: 'Applied, or already applied', schema: { example: { duplicate: false } } }),
    ApiProblems(
      invalidRequest,
      [401, 'INVALID_SIGNATURE', 'The signature does not match the request'],
      [401, 'STALE_TIMESTAMP', 'The timestamp is more than 5 minutes from now'],
      [404, 'NOT_FOUND', 'Booking not found'],
    ),
  );
