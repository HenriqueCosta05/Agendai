import { JwksClient, JwtSigner } from '@nestjs/authentication';
import { eq } from 'drizzle-orm';
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_CHANNELS } from '../../src/features/notifications/notification.js';
import { GoogleKeys } from '../../src/features/outbox/scheduler.guard.js';
import { outboxEvents } from '../../src/shared/database/schema.js';
import { startApi, type Api } from './support/api.js';
import { accept, addClients, joinQueue, queueStatus, scheduleClass, takeSeat } from './support/classes.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';
import { emailOf, RecordingChannel } from './support/outbox.js';

const AUDIENCE = 'https://agendai.example.test/internal/outbox/drain';
const ACCOUNT = 'scheduler@project.iam.example.test';

vi.hoisted(() => {
  vi.stubEnv('DRAIN_AUDIENCE', 'https://agendai.example.test/internal/outbox/drain');
  vi.stubEnv('DRAIN_SERVICE_ACCOUNT', 'scheduler@project.iam.example.test');
  vi.stubEnv('DRAIN_BUDGET_SECONDS', '120');
  vi.stubEnv('MAIL_LIMIT_GLOBAL_PER_DAY', '3');
});

const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keySet = { keys: [{ ...google.publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' }] };
const keys = new JwksClient('https://keys.example.test', { fetch: async () => Response.json(keySet) });

const channel = new RecordingChannel();
let api: Api;
let studio: Studio;

interface TokenOptions {
  key?: KeyObject;
  audience?: string;
  email?: string;
  verified?: boolean;
  issuer?: string;
}

const tokenOf = ({ key = google.privateKey, audience = AUDIENCE, email = ACCOUNT, ...rest }: TokenOptions = {}) => {
  const issuer = rest.issuer ?? 'https://accounts.google.com';
  const signer = new JwtSigner({ key, kid: 'test', issuer, audience, ttl: '5m' });
  return signer.sign({ sub: '1', email, email_verified: rest.verified ?? true });
};

const drain = (token = tokenOf()) =>
  request(api.app.getHttpServer()).post('/internal/outbox/drain').set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  api = await startApi((builder) =>
    builder
      .overrideProvider(NOTIFICATION_CHANNELS)
      .useValue([channel])
      .overrideProvider(GoogleKeys)
      .useValue(keys),
  );
});

afterAll(() => api.close());

beforeEach(async () => {
  Object.assign(channel, { sent: [], attempts: 0, failure: undefined, hold: undefined });
  api.clock.set('2027-03-22T00:00:00Z');
  await api.db.delete(outboxEvents);
  studio = await seedTenant(api.db);
});

const book = async (day: string, hour = '09') => {
  const client = await api.as(studio.clientId);
  await client.book(bookingFor(studio, `2027-04-${day}T${hour}:00:00+01:00`)).expect(201);
};

describe('RNF-30 the drain route', () => {
  it.each([
    ['no token', ''],
    ['a token signed by another key', tokenOf({ key: stranger.privateKey })],
    ['a token for another audience', tokenOf({ audience: 'https://elsewhere.example.test' })],
    ['a token of another service account', tokenOf({ email: 'other@project.iam.example.test' })],
    ['an unverified e-mail', tokenOf({ verified: false })],
    ['another issuer', tokenOf({ issuer: 'https://issuer.example.test' })],
  ])('refuses %s with 401', async (_case, token) => {
    await book('05');
    api.clock.set('2027-04-04T09:00:00+01:00');

    await drain(token).expect(401);

    expect(channel.sent).toEqual([]);
  });

  it('refuses the access token of an application user', async () => {
    const admin = await api.as(studio.adminId);

    await admin.post('/internal/outbox/drain').expect(401);
  });

  it('delivers a due reminder inside the request, and nothing twice', async () => {
    await book('05');
    api.clock.set('2027-04-04T09:00:00+01:00');

    const first = await drain().expect(200);
    const second = await drain().expect(200);

    expect(first.body).toEqual({ processed: 1, outOfTime: false });
    expect(second.body).toEqual({ processed: 0, outOfTime: false });
    expect(channel.to(await emailOf(api, studio.clientId))).toHaveLength(1);
  });

  it('sends each event once when requests overlap', async () => {
    await book('05', '09');
    await book('05', '10');
    await book('05', '11');
    api.clock.set('2027-04-04T11:00:00+01:00');

    await Promise.all([drain().expect(200), drain().expect(200), drain().expect(200)]);

    const ids = channel.sent.map((notification) => notification.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });

  it('stops taking events when its time is spent, and leaves them for the next call', async () => {
    await book('05', '09');
    await book('05', '10');
    api.clock.set('2027-04-04T10:00:00+01:00');
    // A send that takes longer than the whole budget.
    const slow = vi.spyOn(channel, 'send').mockImplementationOnce(async (notification) => {
      api.clock.advance(121_000);
      channel.sent.push(notification);
    });

    const first = await drain().expect(200);
    slow.mockRestore();
    const second = await drain().expect(200);

    expect(first.body).toEqual({ processed: 1, outOfTime: true });
    expect(second.body.processed).toBe(1);
    expect(channel.sent).toHaveLength(2);
  });

  it('does not make a booking wait while a send hangs', async () => {
    await book('05', '09');
    api.clock.set('2027-04-04T09:00:00+01:00');
    let release = () => {};
    channel.hold = new Promise<void>((resolve) => (release = resolve));
    const pending = drain().then((response) => response);
    await vi.waitFor(() => expect(channel.attempts).toBe(1));

    await book('06', '09');
    release();

    expect((await pending).status).toBe(200);
  });

  it('holds every tenant to the global daily limit, and sends the rest later', async () => {
    const other = await seedTenant(api.db);
    for (const hour of ['09', '10']) {
      await book('05', hour);
      const client = await api.as(other.clientId);
      await client.book(bookingFor(other, `2027-04-05T${hour}:00:00+01:00`)).expect(201);
    }
    api.clock.set('2027-04-04T10:00:00+01:00');

    await Promise.all([drain().expect(200), drain().expect(200)]);
    expect(channel.sent).toHaveLength(3);

    const waiting = await api.db.select().from(outboxEvents).where(eq(outboxEvents.status, 'pending'));
    expect(waiting.some((event) => event.dueAt > api.clock.now())).toBe(true);
  });
});

describe('RNF-32 a waitlist offer past its time', () => {
  it('is refused at 31 minutes before the job runs, and passes on by minute 35', async () => {
    const [holder, next, after] = await addClients(api, studio, 3);
    const session = await scheduleClass(api, studio, '2027-04-05T09:00:00+01:00', 2);
    const [other] = await addClients(api, studio, 1);
    await takeSeat(other.caller, session).expect(201);
    const seat = await takeSeat(holder.caller, session).expect(201);
    await joinQueue(next.caller, session).expect(201);
    await joinQueue(after.caller, session).expect(201);
    await holder.caller.post(`/bookings/${seat.body.id}/cancel`).expect(200);
    await drain().expect(200);

    api.clock.advance(31 * 60_000);
    const late = await accept(next.caller, session).expect(422);
    expect(late.body.code).toBe('OFFER_EXPIRED');

    // The scheduler runs every 5 minutes, so the latest call for this offer is at minute 35.
    api.clock.advance(4 * 60_000);
    await drain().expect(200);

    expect(await queueStatus(api, session, after.id)).toBe('offered');
    expect(channel.to(await emailOf(api, after.id))).toHaveLength(1);
  });
});
