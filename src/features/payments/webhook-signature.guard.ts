import {
  Injectable,
  NotFoundException,
  type CanActivate,
  type ExecutionContext,
  type RawBodyRequest,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Env } from '../../shared/config/env.schema.js';
import { problem } from '../../shared/errors/problem.js';
import { Clock } from '../../shared/time/clock.js';

export const TIMESTAMP_HEADER = 'x-webhook-timestamp';
export const SIGNATURE_HEADER = 'x-webhook-signature';
const TOLERANCE_MS = 5 * 60_000;

/** `sha256=` and the HMAC of `<timestamp>.<body as sent>`, so neither part can be changed alone. */
export const signWebhook = (secret: string, timestamp: string, body: Buffer | string) =>
  `sha256=${createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex')}`;

// Digests always have the same length, which timingSafeEqual requires: characters are not bytes.
const digest = (value: string) => createHash('sha256').update(value).digest();
const sameText = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

@Injectable()
export class WebhookSignatureGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly clock: Clock,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const secret = this.config.get('WEBHOOK_HMAC_SECRET', { infer: true });
    if (!secret) {
      throw new NotFoundException();
    }
    const request = context.switchToHttp().getRequest<RawBodyRequest<Request>>();
    const timestamp = request.header(TIMESTAMP_HEADER) ?? '';
    const expected = signWebhook(secret, timestamp, request.rawBody ?? '');
    if (!request.rawBody || !sameText(request.header(SIGNATURE_HEADER) ?? '', expected)) {
      throw problem(401, 'INVALID_SIGNATURE', 'The signature does not match the request');
    }
    // Checked after the signature, so only the provider learns that its clock or a replay is the problem.
    if (!/^\d{1,12}$/.test(timestamp) || Math.abs(this.clock.now().getTime() - Number(timestamp) * 1000) > TOLERANCE_MS) {
      throw problem(401, 'STALE_TIMESTAMP', 'The timestamp is more than 5 minutes from now');
    }
    return true;
  }
}
