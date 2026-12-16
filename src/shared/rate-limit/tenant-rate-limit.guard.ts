import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerException, ThrottlerStorage } from '@nestjs/throttler';
import type { Env } from '../config/env.schema.js';

const MINUTE_MS = 60_000;

type Request = { user?: { tenantId?: string } };
type Response = { header(name: string, value: string): void };

/** One budget for all users of a tenant, whatever their address. Runs after authentication. */
@Injectable()
export class TenantRateLimitGuard implements CanActivate {
  constructor(
    @Inject(ThrottlerStorage) private readonly storage: ThrottlerStorage,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const tenantId = http.getRequest<Request>().user?.tenantId;
    if (!tenantId) {
      return true;
    }
    const limit = this.config.get('TENANT_RATE_LIMIT_PER_MINUTE', { infer: true });
    const key = `tenant:${tenantId}`;
    const record = await this.storage.increment(key, MINUTE_MS, limit, MINUTE_MS, 'tenant');
    if (record.isBlocked) {
      http.getResponse<Response>().header('Retry-After', String(record.timeToBlockExpire));
      throw new ThrottlerException();
    }
    return true;
  }
}
