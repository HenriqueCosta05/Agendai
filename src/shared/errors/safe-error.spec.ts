import { describe, expect, it } from 'vitest';
import { safeError, safeStack } from './safe-error.js';

const queryError = () => {
  const cause = new Error('duplicate key value violates unique constraint "users_email_unique"');
  const message = 'Failed query: insert into "users"\nparams: ana@example.test,$argon2id$v=19$secret-hash';
  return Object.assign(new Error(message, { cause }), { params: ['ana@example.test'] });
};

describe('safeError', () => {
  it('keeps the database message and drops the query parameters', () => {
    const stack = safeStack(queryError());

    expect(stack).toContain('duplicate key value');
    expect(stack).not.toContain('ana@example.test');
    expect(stack).not.toContain('secret-hash');
    expect(stack).toMatch(/\n\s+at /);
  });

  it('removes e-mail addresses from any other message', () => {
    expect(safeError(new Error('550 mailbox <ana@example.test> unknown')).message).toBe('550 mailbox <[address]> unknown');
  });

  it('accepts something that is not an error', () => {
    expect(safeError('plain').message).toBe('plain');
  });
});
