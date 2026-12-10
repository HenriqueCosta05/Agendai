import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { z } from 'zod';
import { problem } from '../errors/problem.js';

const uuid = z.uuid();

/** Requires a UUID in `Idempotency-Key` and rewrites it in lower case, without the optional quotes. */
@Injectable()
export class IdempotencyKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const raw = request.headers['idempotency-key']?.trim();
    if (!raw) {
      throw problem(400, 'IDEMPOTENCY_KEY_REQUIRED', 'The Idempotency-Key header is required');
    }
    const key = raw.replace(/^"(.*)"$/, '$1').toLowerCase();
    if (!uuid.safeParse(key).success) {
      throw problem(400, 'IDEMPOTENCY_KEY_INVALID', 'The Idempotency-Key header must be a UUID');
    }
    request.headers['idempotency-key'] = key;
    return true;
  }
}
