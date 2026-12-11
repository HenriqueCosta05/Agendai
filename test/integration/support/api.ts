import 'reflect-metadata';
import { TokenService } from '@nestjs/authentication';
import { Test } from '@nestjs/testing';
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

const createApp = async (clock: TestClock) => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Clock)
    .useValue(clock)
    .compile();
  return moduleRef.createNestApplication<NestExpressApplication>();
};

/** The real application on the test database, with a clock that starts at `NOW` and only tests move. */
export const startApi = async () => {
  const clock = new TestClock();
  const app = await createApp(clock);
  // The same order as main.ts: the documentation routes are added before the app starts.
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  const db = drizzle(inject('databaseUrl'));
  const tokens = app.get(TokenService, { strict: false });

  const as = async (userId: string) => {
    const { accessToken } = await tokens.issue(userId, { method: 'password', claims: { amr: ['pwd'] } });
    const authorization = `Bearer ${accessToken}`;
    const http = () => request(app.getHttpServer());
    return {
      get: (path: string) => http().get(path).set('Authorization', authorization),
      patch: (path: string, body: object) => http().patch(path).set('Authorization', authorization).send(body),
      book: (body: object, key: string = randomUUID()) =>
        http().post('/bookings').set('Authorization', authorization).set('Idempotency-Key', key).send(body),
    };
  };

  const close = async () => {
    await app.close();
    await db.$client.end();
  };

  return { app, db, as, close, clock };
};

export type Api = Awaited<ReturnType<typeof startApi>>;
export type Caller = Awaited<ReturnType<Api['as']>>;
