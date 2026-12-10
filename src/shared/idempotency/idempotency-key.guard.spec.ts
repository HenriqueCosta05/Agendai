import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { IdempotencyKeyGuard } from './idempotency-key.guard.js';

const guard = new IdempotencyKeyGuard();

const contextWith = (headers: Record<string, string>) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as unknown as ExecutionContext;

const codeFor = (headers: Record<string, string>) => {
  try {
    guard.canActivate(contextWith(headers));
    return 'accepted';
  } catch (error) {
    return (error as { getResponse(): { code: string } }).getResponse().code;
  }
};

describe('IdempotencyKeyGuard', () => {
  it('rejects a missing key and a key that is not a UUID', () => {
    expect(codeFor({})).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(codeFor({ 'idempotency-key': 'order-1' })).toBe('IDEMPOTENCY_KEY_INVALID');
  });

  it('normalises quotes and case, so both forms are one key', () => {
    const headers = { 'idempotency-key': '"3F2504E0-4F89-41D3-9A0C-0305E82C3301"' };

    expect(codeFor(headers)).toBe('accepted');
    expect(headers['idempotency-key']).toBe('3f2504e0-4f89-41d3-9a0c-0305e82c3301');
  });
});
