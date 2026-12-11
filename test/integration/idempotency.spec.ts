import { idempotencyStoreContract } from '@nestjs/idempotency/testing';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, idempotencyKeys } from '../../src/shared/database/schema.js';
import { DrizzleIdempotencyStore } from '../../src/shared/idempotency/drizzle-idempotency.store.js';
import { startApi, type Api, type Caller } from './support/api.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let studio: Studio;
let client: Caller;

beforeAll(async () => {
  api = await startApi();
  studio = await seedTenant(api.db);
  client = await api.as(studio.clientId);
});

afterAll(() => api.close());

const at = (hour: string) => bookingFor(studio, `2027-04-05T${hour}:00+01:00`);

const bookingsWithKey = (key: string) => api.db.select().from(bookings).where(eq(bookings.idempotencyKey, key));

describe('RF-05 Idempotency-Key', () => {
  it('creates one booking and repeats the response for the same key and body', async () => {
    const key = randomUUID();

    const responses = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      responses.push(await client.book(at('09:00'), key).expect(201));
    }

    expect(responses[1].body).toEqual(responses[0].body);
    expect(responses[2].body).toEqual(responses[0].body);
    expect(await bookingsWithKey(key)).toHaveLength(1);
  });

  it('answers 422 IDEMPOTENCY_MISMATCH for the same key with another body', async () => {
    const key = randomUUID();
    await client.book(at('10:00'), key).expect(201);

    const response = await client.book(at('11:00'), key).expect(422);

    expect(response.body.code).toBe('IDEMPOTENCY_MISMATCH');
  });

  it('requires a UUID key', async () => {
    expect((await client.book(at('11:00'), 'abc').expect(400)).body.code).toBe('IDEMPOTENCY_KEY_INVALID');
    expect((await client.book(at('11:00'), '').expect(400)).body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('keeps the outcome for 24 hours, a refusal included', async () => {
    await api.db.delete(idempotencyKeys);
    const key = randomUUID();
    const first = await client.book(at('09:00'), key).expect(409);

    const retry = await client.book(at('09:00'), key).expect(409);

    expect(retry.body).toEqual(first.body);
    expect(retry.headers['content-type']).toContain('application/problem+json');
    // Idempotency records run on the database clock, so the lifetime is measured on that clock too.
    const hours = sql<number>`extract(epoch FROM ${idempotencyKeys.expiresAt} - now()) / 3600`.mapWith(Number);
    const [record] = await api.db.select({ hours }).from(idempotencyKeys);
    expect(record.hours).toBeCloseTo(24, 1);
  });

  it('creates one booking when the same key arrives many times at once', async () => {
    const key = randomUUID();
    const body = bookingFor(studio, '2027-04-07T09:00:00+01:00');

    const responses = await Promise.all(Array.from({ length: 10 }, () => client.book(body, key)));

    const codes = responses.map((response) => response.body.code ?? response.status);
    expect(codes.filter((code) => code !== 201 && code !== 'IDEMPOTENCY_KEY_IN_USE')).toEqual([]);
    expect(await bookingsWithKey(key)).toHaveLength(1);
  });

  it('returns the booking when the record was lost after the insert, as after a crash', async () => {
    const key = randomUUID();
    const first = await client.book(at('11:00'), key).expect(201);
    await api.db.delete(idempotencyKeys);

    const retry = await client.book(at('11:00'), key).expect(201);

    expect(retry.body).toEqual(first.body);
    expect(await bookingsWithKey(key)).toHaveLength(1);
  });
});

describe('IdempotencyStore contract', () => {
  const cases = idempotencyStoreContract(() => api.app.get(DrizzleIdempotencyStore, { strict: false }), {
    concurrent: true,
  });

  it.each(cases)('$name', ({ run }) => run());
});
