import { getDrizzleToken } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Api } from './support/api.js';

let healthy: Api;
let cut: Api;

beforeAll(async () => {
  healthy = await startApi();
  // The API's connection points at a port with nothing behind it, as in a database outage.
  cut = await startApi((builder) =>
    builder.overrideProvider(getDrizzleToken()).useValue(drizzle('postgres://nobody@127.0.0.1:1/none')),
  );
});

afterAll(async () => {
  await healthy.close();
  await cut.close();
});

const get = (api: Api, path: string) => request(api.app.getHttpServer()).get(path);

describe('RNF-11 liveness and readiness', () => {
  it('answers both without a token while the database is there', async () => {
    await get(healthy, '/health').expect(200, { status: 'ok' });
    await get(healthy, '/ready').expect(200, { status: 'ready' });
  });

  it('stays alive but not ready when the database does not answer', async () => {
    await get(cut, '/health').expect(200);

    const response = await get(cut, '/ready').expect(503);

    expect(response.body.code).toBe('DATABASE_UNAVAILABLE');
    expect(JSON.stringify(response.body)).not.toContain('127.0.0.1');
  });
});
