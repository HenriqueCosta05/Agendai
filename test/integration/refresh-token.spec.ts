import { eq } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refreshTokens, users } from '../../src/shared/database/schema.js';
import { startApi, type Api } from './support/api.js';

let api: Api;
const password = randomUUID();

beforeAll(async () => {
  api = await startApi();
});

afterAll(() => api.close());

const http = () => request(api.app.getHttpServer());

const signUp = async () => {
  const email = `${randomUUID()}@example.test`;
  const { body } = await http()
    .post('/auth/sign-up')
    .send({ tenantName: 'Clinic', name: 'Owner', email, password })
    .expect(201);
  return { email, refreshToken: body.refreshToken as string };
};

const refresh = (refreshToken: string) => http().post('/auth/token/refresh').send({ refreshToken });

const rowsOf = async (email: string) => {
  const [{ id }] = await api.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  return api.db.select().from(refreshTokens).where(eq(refreshTokens.userId, id));
};

describe('RNF-16 rotating refresh tokens', () => {
  it('gives a new token at each refresh and stores only digests', async () => {
    const { email, refreshToken } = await signUp();

    const next = await refresh(refreshToken).expect(200);

    expect(next.body.refreshToken).not.toBe(refreshToken);
    const stored = JSON.stringify(await rowsOf(email));
    expect(stored).not.toContain(refreshToken);
    expect(stored).not.toContain(next.body.refreshToken);
    expect(stored).toContain(createHash('sha256').update(next.body.refreshToken).digest('base64url'));
  });

  it('revokes the whole session when an old token comes back, and no other session', async () => {
    const { email, refreshToken: first } = await signUp();
    const elsewhere = await http().post('/auth/token').send({ email, password }).expect(200);
    const second = (await refresh(first).expect(200)).body.refreshToken;
    const third = (await refresh(second).expect(200)).body.refreshToken;

    await refresh(first).expect(401);

    await refresh(third).expect(401);
    await refresh(elsewhere.body.refreshToken).expect(200);
  });

  it('lets at most one of several concurrent uses of a token through, then closes the session', async () => {
    const { refreshToken } = await signUp();

    const responses = await Promise.all(Array.from({ length: 8 }, () => refresh(refreshToken)));

    const winners = responses.filter((response) => response.status === 200);
    expect(winners.length).toBeLessThanOrEqual(1);
    expect(responses.filter((response) => response.status === 401)).toHaveLength(8 - winners.length);
    for (const winner of winners) {
      await refresh(winner.body.refreshToken).expect(401);
    }
  });
});
