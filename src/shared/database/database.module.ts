import { Global, Module, type MiddlewareConsumer, type NestModule, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DrizzleModule, InjectDrizzle } from '@nestjs/drizzle';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { NextFunction, Request, Response } from 'express';
import type { Env } from '../config/env.schema.js';
import { WORKER_DB, workerDatabaseUrl } from './connections.js';
import { openScope } from './db-scope.js';
import { assertRestrictedRole } from './role-check.js';
import { ScopedPool } from './scoped-pool.js';

// Without a timeout, a request waits for a connection for as long as the network stays silent.
const database = (connectionString: string) =>
  drizzle({ client: new ScopedPool({ connectionString, connectionTimeoutMillis: 10_000 }) });

type Pooled = NodePgDatabase & { $client: ScopedPool };

/** The API's connection and the worker's, each with its own database role. */
@Global()
@Module({
  imports: [
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({ db: database(config.get('DATABASE_URL', { infer: true })) }),
    }),
    DrizzleModule.forRootAsync({
      name: WORKER_DB,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({ db: database(workerDatabaseUrl(config)) }),
    }),
  ],
})
export class DatabaseModule implements NestModule, OnApplicationBootstrap {
  constructor(
    private readonly config: ConfigService<Env, true>,
    @InjectDrizzle() private readonly api: Pooled,
    @InjectDrizzle(WORKER_DB) private readonly worker: Pooled,
  ) {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply((_request: Request, _response: Response, next: NextFunction) => openScope(next)).forRoutes('*path');
  }

  async onApplicationBootstrap() {
    if (this.config.get('NODE_ENV', { infer: true }) !== 'production') {
      return;
    }
    await assertRestrictedRole(this.api.$client, 'agendai_api');
    await assertRestrictedRole(this.worker.$client, 'agendai_worker');
  }
}
