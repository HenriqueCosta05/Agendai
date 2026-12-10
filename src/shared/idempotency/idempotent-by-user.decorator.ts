import { applyDecorators, UseGuards } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { IdempotencyKeyGuard } from './idempotency-key.guard.js';

interface Caller {
  user?: { id: string; tenantId: string };
}

// Keys are private to one user of one tenant. Failing without a user keeps callers from sharing a namespace.
const callerScope = ({ user }: Caller) => {
  if (!user) {
    throw new Error('An idempotent route must be authenticated');
  }
  return `${user.tenantId}:${user.id}`;
};

/** Requires a UUID `Idempotency-Key` and replays the first outcome for 24 hours. */
export const IdempotentByUser = () =>
  applyDecorators(UseGuards(IdempotencyKeyGuard), Idempotent({ required: true, ttl: '24h', scope: callerScope }));
