import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OUTBOX_QUEUE } from '../../src/features/outbox/queues.js';
import { outboxEvents } from '../../src/shared/database/schema.js';
import { NOW } from './support/clock.js';
import { accept, addClients, joinQueue, scheduleClass, takeSeat } from './support/classes.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';
import { eventsOf, startOutbox } from './support/outbox.js';

let outbox: Awaited<ReturnType<typeof startOutbox>>;
let studio: Studio;
let release: () => void;

beforeAll(async () => {
  outbox = await startOutbox();
});

afterAll(() => outbox.api.close());

beforeEach(async () => {
  outbox.api.clock.set(NOW);
  await outbox.api.db.delete(outboxEvents);
  outbox.channel.sent = [];
  studio = await seedTenant(outbox.api.db);
});

const START = '2027-04-05T09:00:00+01:00';
const DAY_BEFORE = new Date(Date.parse(START) - 24 * 3_600_000);

/** Starts a worker pass and stops it in the middle of a send, as a mail server that does not answer. */
const sendSlowly = async () => {
  outbox.channel.hold = new Promise((resolve) => (release = resolve));
  const attempts = outbox.channel.attempts;
  const pass = outbox.worker.runOnce();
  await vi.waitFor(() => expect(outbox.channel.attempts).toBe(attempts + 1));
  return async () => {
    release();
    outbox.channel.hold = undefined;
    await pass;
  };
};

// The request must answer while the send is still held, so it cannot be waiting for it.
const whileSending = async <T>(finish: () => Promise<void>, request: PromiseLike<T>): Promise<T> => {
  let response: T | undefined;
  const done = request.then((value) => (response = value));
  try {
    await vi.waitFor(() => expect(response).toBeDefined(), { timeout: 3_000 });
    return response!;
  } catch (error) {
    await finish();
    await done;
    throw error;
  }
};

describe('a slow mail server', () => {
  it('does not hold up accepting an offer or joining the queue of that class', async () => {
    const sessionId = await scheduleClass(outbox.api, studio, START, 2);
    const [a, b, invited, late] = await addClients(outbox.api, studio, 4);
    const { body } = await takeSeat(a.caller, sessionId).expect(201);
    await takeSeat(b.caller, sessionId).expect(201);
    await joinQueue(invited.caller, sessionId).expect(201);
    outbox.api.clock.set('2027-04-01T12:00:00Z');
    await a.caller.post(`/bookings/${body.id}/cancel`).expect(200);
    const finish = await sendSlowly();

    expect((await whileSending(finish, accept(invited.caller, sessionId))).status).toBe(201);
    expect((await whileSending(finish, joinQueue(late.caller, sessionId))).status).toBe(201);
    await finish();
  });

  it('does not hold up cancelling a seat whose reminder is going out', async () => {
    const sessionId = await scheduleClass(outbox.api, studio, START, 2);
    const [a, b] = await addClients(outbox.api, studio, 2);
    const { body } = await takeSeat(a.caller, sessionId).expect(201);
    outbox.api.clock.set(DAY_BEFORE);
    const finish = await sendSlowly();

    const cancelled = await whileSending(finish, a.caller.post(`/bookings/${body.id}/cancel`));

    expect(cancelled.status).toBe(200);
    expect((await whileSending(finish, takeSeat(b.caller, sessionId))).status).toBe(201);
    await finish();
  });

  it('records the reminder that was already going out, and sends no other', async () => {
    const client = await outbox.api.as(studio.clientId);
    const { body } = await client.book(bookingFor(studio, START)).expect(201);
    outbox.api.clock.set(DAY_BEFORE);
    const finish = await sendSlowly();

    expect((await whileSending(finish, client.post(`/bookings/${body.id}/cancel`))).status).toBe(200);
    await finish();
    outbox.api.clock.set(new Date(Date.parse(START) - 2 * 3_600_000));
    await outbox.worker.runOnce();

    expect(outbox.channel.sent).toHaveLength(1);
    const events = await eventsOf(outbox.api, studio.tenantId, body.id);
    expect(events.map((event) => event.status)).toEqual(['processed', 'cancelled']);
  });

  it('is delivered once the claim of a worker that died while sending runs out', async () => {
    const client = await outbox.api.as(studio.clientId);
    const { body } = await client.book(bookingFor(studio, START)).expect(201);
    outbox.api.clock.set(DAY_BEFORE);
    const claimedUntil = new Date(DAY_BEFORE.getTime() + 60_000);
    // What a killed process leaves behind: the event claimed, and nothing recorded.
    await outbox.api.db.update(outboxEvents).set({ claimedUntil });

    await outbox.worker.runOnce();
    expect(outbox.channel.sent).toHaveLength(0);
    outbox.api.clock.set(claimedUntil);
    await outbox.worker.runOnce();

    expect(outbox.channel.sent).toHaveLength(1);
    expect((await eventsOf(outbox.api, studio.tenantId, body.id))[0].status).toBe('processed');
  });

  it('is not sent a second copy when the same event is delivered again meanwhile', async () => {
    const client = await outbox.api.as(studio.clientId);
    const { body } = await client.book(bookingFor(studio, START)).expect(201);
    outbox.api.clock.set(DAY_BEFORE);
    const finish = await sendSlowly();
    const [reminder] = await eventsOf(outbox.api, studio.tenantId, body.id);
    await outbox.queue.send(OUTBOX_QUEUE, { eventId: reminder.id, tenantId: studio.tenantId });
    const attempts = outbox.channel.attempts;

    const second = outbox.worker.runOnce().then(() => 'passed');

    expect(await whileSending(finish, second)).toBe('passed');
    expect(outbox.channel.attempts).toBe(attempts);
    await finish();
    expect(outbox.channel.sent).toHaveLength(1);
  });
});
