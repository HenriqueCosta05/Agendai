import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signWebhook } from '../../src/features/payments/webhook-signature.guard.js';
import { paymentEvents } from '../../src/shared/database/schema.js';
import { NOW, startApi, type Api } from './support/api.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';

// Made up for each run, so no secret is written in the repository.
const key = vi.hoisted(() => {
  const generated = `${crypto.randomUUID()}${crypto.randomUUID()}`;
  vi.stubEnv('WEBHOOK_HMAC_SECRET', generated);
  return generated;
});

let api: Api;
let studio: Studio;
let hour = 8;

beforeAll(async () => {
  api = await startApi();
  studio = await seedTenant(api.db);
});

afterAll(() => api.close());

// Each booking takes another day, so none collides with an earlier one.
const newBooking = async () => {
  hour += 1;
  const client = await api.as(studio.clientId);
  const startsAt = `2027-04-${String(hour).padStart(2, '0')}T09:00:00+01:00`;
  const { body } = await client.book(bookingFor(studio, startsAt)).expect(201);
  return body.id as string;
};

const paymentStatusOf = async (id: string) => {
  const admin = await api.as(studio.adminId);
  const { body } = await admin.get(`/bookings/${id}`).expect(200);
  return body.paymentStatus as string | null;
};

const event = (bookingId: string, type = 'payment.succeeded') => ({
  id: `evt_${randomUUID()}`,
  type,
  tenantId: studio.tenantId,
  bookingId,
  amountCents: 15_000,
});

const secondsFromNow = (offset: number) => String(NOW.getTime() / 1000 + offset);

interface Sending {
  timestamp?: string;
  signature?: string;
  body?: string;
}

// The body goes out as the exact text that was signed.
const send = (payload: object, { timestamp = secondsFromNow(0), ...rest }: Sending = {}) => {
  const signed = JSON.stringify(payload, null, 2);
  return request(api.app.getHttpServer())
    .post('/webhooks/payments')
    .set('Content-Type', 'application/json')
    .set('X-Webhook-Timestamp', timestamp)
    .set('X-Webhook-Signature', rest.signature ?? signWebhook(key, timestamp, signed))
    // As bytes: with a text body Node encodes the headers as UTF-8 too, and a server never sees a lone é.
    .serialize((body: string) => body)
    .send(Buffer.from(rest.body ?? signed));
};

const recorded = (eventId: string) => api.db.select().from(paymentEvents).where(eq(paymentEvents.eventId, eventId));

describe('RF-16 payment webhook', () => {
  it('marks the booking paid', async () => {
    const id = await newBooking();
    expect(await paymentStatusOf(id)).toBeNull();

    await send(event(id)).expect(200, { duplicate: false });

    expect(await paymentStatusOf(id)).toBe('paid');
  });

  it('processes an event delivered twice, or twice at once, a single time', async () => {
    const payment = event(await newBooking());

    const responses = await Promise.all([send(payment), send(payment), send(payment)]);
    const later = await send(payment).expect(200);

    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(responses.filter((response) => !response.body.duplicate)).toHaveLength(1);
    expect(later.body).toEqual({ duplicate: true });
    expect(await recorded(payment.id)).toHaveLength(1);
  });

  it('does not let a failure that arrives late undo a confirmed payment', async () => {
    const id = await newBooking();
    await send(event(id, 'payment.failed')).expect(200);
    expect(await paymentStatusOf(id)).toBe('failed');
    await send(event(id)).expect(200);

    await send(event(id, 'payment.failed')).expect(200);

    expect(await paymentStatusOf(id)).toBe('paid');
  });

  it.each([
    ['a wrong signature', { signature: `sha256=${'0'.repeat(64)}` }],
    // As long as a real one in characters, one byte longer once encoded.
    ['a signature with a character outside ASCII', { signature: `sha256=é${'0'.repeat(63)}` }],
    ['no signature', { signature: '' }],
    ['a signature of another body', { body: '{"id":"evt_changed"}' }],
  ])('answers 401 to %s and records nothing', async (_case, sending) => {
    const payment = event(await newBooking());

    const response = await send(payment, sending).expect(401);

    expect(response.body.code).toBe('INVALID_SIGNATURE');
    expect(await recorded(payment.id)).toEqual([]);
  });

  it.each([-301, 301])('answers 401 to a signed request %d seconds from now', async (offset) => {
    const payment = event(await newBooking());

    const response = await send(payment, { timestamp: secondsFromNow(offset) }).expect(401);

    expect(response.body.code).toBe('STALE_TIMESTAMP');
    expect(await recorded(payment.id)).toEqual([]);
  });

  it('answers 404 for a booking of another tenant, and records nothing', async () => {
    const other = await seedTenant(api.db);
    const payment = { ...event(await newBooking()), tenantId: other.tenantId };

    await send(payment).expect(404);

    expect(await recorded(payment.id)).toEqual([]);
  });

  it('refuses a signed body of the wrong shape', async () => {
    await send({ id: 'evt_incomplete' }).expect(400);
  });
});
