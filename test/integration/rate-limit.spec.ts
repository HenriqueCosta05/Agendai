import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApi, type Api, type Caller } from './support/api.js';
import { seedTenant } from './support/fixtures.js';

vi.hoisted(() => {
  vi.stubEnv('RATE_LIMIT_PER_MINUTE', '3');
  vi.stubEnv('AUTH_RATE_LIMIT_PER_MINUTE', '2');
  vi.stubEnv('TRUST_PROXY_HOPS', '1');
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('TENANT_RATE_LIMIT_PER_MINUTE', '4');
  vi.stubEnv('METRICS_TOKEN', 'a-scrape-token-used-only-by-this-test');
});

let api: Api;

beforeAll(async () => {
  api = await startApi();
});

afterAll(() => api.close());

const send = async (method: 'get' | 'post', path: string, ip: string, times: number) => {
  const responses = [];
  for (let attempt = 0; attempt < times; attempt += 1) {
    responses.push(await request(api.app.getHttpServer())[method](path).set('X-Forwarded-For', ip).send({}));
  }
  return responses;
};

describe('rate limit', () => {
  it('counts refused credentials and answers 429 as a problem with Retry-After', async () => {
    const responses = await send('get', '/bookings', '198.51.100.1', 4);

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 429]);
    expect(responses[3].body).toMatchObject({ status: 429, code: 'TOO_MANY_REQUESTS' });
    expect(responses[3].headers['content-type']).toContain('application/problem+json');
    expect(Number(responses[3].headers['retry-after'])).toBeGreaterThan(0);
  });

  it('is stricter under /auth, and separate for each client behind the proxy', async () => {
    const first = await send('post', '/auth/token', '198.51.100.2', 3);
    const other = await send('post', '/auth/token', '198.51.100.3', 1);

    expect(first.map((response) => response.status)).toEqual([400, 400, 429]);
    expect(other[0].status).toBe(400);
  });

  it('leaves the metrics scrape alone, and serves it only with its token', async () => {
    const server = api.app.getHttpServer();
    const scrape = () =>
      request(server).get('/metrics').set('Authorization', 'Bearer a-scrape-token-used-only-by-this-test');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await scrape().expect(200);
    }

    await request(server).get('/metrics').expect(401);
    await request(server).get('/metrics').set('Authorization', 'Bearer wrong').expect(401);
  });

  it('RNF-13 shares one budget between the users of a tenant, from any address', async () => {
    const studio = await seedTenant(api.db);
    const other = await seedTenant(api.db);
    const admin = await api.as(studio.adminId);
    const client = await api.as(studio.clientId);
    const get = (caller: Caller, ip: string) => caller.get('/me').set('X-Forwarded-For', ip);

    for (const [caller, ip] of [[admin, '203.0.113.1'], [client, '203.0.113.2']] as const) {
      await get(caller, ip).expect(200);
      await get(caller, ip).expect(200);
    }
    const refused = await get(admin, '203.0.113.3').expect(429);

    expect(refused.body).toMatchObject({ status: 429, code: 'TOO_MANY_REQUESTS' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    await get(await api.as(other.adminId), '203.0.113.4').expect(200);
  });
});

describe('API description in production', () => {
  it('is not served unless asked for', async () => {
    const server = api.app.getHttpServer();

    await request(server).get('/docs').expect(404);
    await request(server).get('/docs-json').expect(404);
  });
});
