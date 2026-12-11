import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';

/** The connection name of the worker, which may read the outbox and the queue of every tenant. */
export const WORKER_DB = 'worker';

// One URL for both only works outside production, where the login may bypass row level security.
export const workerDatabaseUrl = (config: ConfigService<Env, true>): string =>
  config.get('WORKER_DATABASE_URL', { infer: true }) || config.get('DATABASE_URL', { infer: true });
