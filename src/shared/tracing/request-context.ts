import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export const requestContext = new AsyncLocalStorage<{ requestId: string }>();

export const currentRequestId = (): string | undefined => requestContext.getStore()?.requestId;

// The caller's id goes into logs and headers, so only a short, plain token is accepted.
const ACCEPTED_ID = /^[\w.:-]{1,128}$/;

export const requestIdFrom = (header: unknown): string =>
  typeof header === 'string' && ACCEPTED_ID.test(header) ? header : randomUUID();
