import { Module, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Env } from '../config/env.schema.js';

const isAuthRoute = (context: ExecutionContext) =>
  context.switchToHttp().getRequest<{ path: string }>().path.toLowerCase().startsWith('/auth/');

// Counters live in this process: each instance allows the whole limit on its own.
const limits = (config: ConfigService<Env, true>) => {
  const general = config.get('RATE_LIMIT_PER_MINUTE', { infer: true });
  const auth = config.get('AUTH_RATE_LIMIT_PER_MINUTE', { infer: true });
  return [{ ttl: 60_000, limit: (context: ExecutionContext) => (isAuthRoute(context) ? auth : general) }];
};

/** Per IP and route. Import it before authentication, so that refused credentials are counted too. */
@Module({
  imports: [ThrottlerModule.forRootAsync({ inject: [ConfigService], useFactory: limits })],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class RateLimitModule {}
