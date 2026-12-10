import { describe, expect, it } from 'vitest';
import { currentRequestId, requestContext, requestIdFrom } from './request-context.js';

const UUID = /^[0-9a-f-]{36}$/;

describe('request context', () => {
  it('keeps a plain caller id', () => {
    expect(requestIdFrom('lb-7f3a.1:2')).toBe('lb-7f3a.1:2');
  });

  it('replaces a missing, long or unsafe id with a new UUID', () => {
    for (const header of [undefined, '', 'a'.repeat(129), 'x\nfake log line', ['a', 'b']]) {
      expect(requestIdFrom(header)).toMatch(UUID);
    }
  });

  it('is readable across an await inside the request', async () => {
    const seen = await requestContext.run({ requestId: 'r1' }, async () => {
      await Promise.resolve();
      return currentRequestId();
    });

    expect(seen).toBe('r1');
    expect(currentRequestId()).toBeUndefined();
  });
});
