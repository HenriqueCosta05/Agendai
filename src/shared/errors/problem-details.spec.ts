import { BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { toProblem } from './problem-details.js';
import { problem } from './problem.js';

describe('toProblem', () => {
  it('keeps the code of a domain error', () => {
    expect(toProblem(problem(409, 'SLOT_TAKEN', 'Taken'))).toEqual({
      type: 'urn:agendai:problem:slot-taken',
      title: 'Conflict',
      status: 409,
      code: 'SLOT_TAKEN',
      detail: 'Taken',
    });
  });

  it('renames the code of a reused idempotency key', () => {
    expect(toProblem(problem(422, 'IDEMPOTENCY_KEY_REUSED', 'Used')).code).toBe('IDEMPOTENCY_MISMATCH');
  });

  it('derives a code from the status or the authentication error code', () => {
    expect(toProblem(new NotFoundException('Unit not found')).code).toBe('NOT_FOUND');
    const refused = new UnauthorizedException(undefined, { errorCode: 'missing_credentials' });
    expect(toProblem(refused).code).toBe('MISSING_CREDENTIALS');
  });
});

describe('toProblem on invalid or unexpected input', () => {
  it('lists validation messages', () => {
    const result = toProblem(new BadRequestException(['from: Required']));

    expect(result).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', errors: ['from: Required'] });
  });

  it('keeps the status of a body parser error', () => {
    const tooLarge = Object.assign(new Error('request entity too large'), { status: 413, expose: true });

    expect(toProblem(tooLarge)).toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' });
  });

  it('hides the message of an unknown error', () => {
    const result = toProblem(new Error('connection refused at 10.0.0.1'));

    expect(result).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
    expect(result.detail).toBeUndefined();
  });
});
