import 'reflect-metadata';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { inject } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureHttp } from '../../../src/shared/http/configure-http.js';
import { Clock } from '../../../src/shared/time/clock.js';
import { TestClock } from './clock.js';

export { NOW } from './clock.js';

type Overrides = (builder: TestingModuleBuilder) => TestingModuleBuilder;

const createApp = async (clock: TestClock, overrides: Overrides) => {
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Clock)
    .useValue(clock);
  const moduleRef = await overrides(builder).compile();
  return moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
};

// Requests signed as one user.
const callerFor = (app: NestExpressApplication, tokens: TokenService) => async (userId: string) => {
  const { accessToken } = await tokens.issue(userId, { method: 'password', claims: { amr: ['pwd'] } });
  const authorization = `Bearer ${accessToken}`;
  const http = () => request(app.getHttpServer());
  return {
    get: (path: string) => http().get(path).set('Authorization', authorization),
    patch: (path: string, body: object) => http().patch(path).set('Authorization', authorization).send(body),
    put: (path: string, body: object) => http().put(path).set('Authorization', authorization).send(body),
    delete: (path: string) => http().delete(path).set('Authorization', authorization),
    post: (path: string, body: object = {}, key: string = randomUUID()) =>
      http().post(path).set('Authorization', authorization).set('Idempotency-Key', key).send(body),
    book: (body: object, key: string = randomUUID()) =>
      http().post('/bookings').set('Authorization', authorization).set('Idempotency-Key', key).send(body),
  };
};

/** The real application on the test database, with a clock that starts at `NOW` and only tests move. */
export const startApi = async (overrides: Overrides = (builder) => builder) => {
  const clock = new TestClock();
  const app = await createApp(clock, overrides);
  // The same order as main.ts: the documentation routes are added before the app starts.
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  const db = drizzle(inject('adminDatabaseUrl'));
  const tokens = app.get(TokenService, { strict: false });

  const close = async () => {
    await app.close();
    await db.$client.end();
  };

  return { app, db, as: callerFor(app, tokens), close, clock };
};

export type Api = Awaited<ReturnType<typeof startApi>>;
export type Caller = Awaited<ReturnType<Api['as']>>;
