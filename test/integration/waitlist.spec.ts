import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { outboxEvents } from '../../src/shared/database/schema.js';
import { NOW } from './support/clock.js';
import { accept, addClients, joinQueue, queueStatus, scheduleClass, seatsOf, takeSeat } from './support/classes.js';
import { seedTenant, type Studio } from './support/fixtures.js';
import { emailOf, startOutbox } from './support/outbox.js';

let outbox: Awaited<ReturnType<typeof startOutbox>>;
let studio: Studio;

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
const MINUTE = 60_000;
const CANCELLED_AT = new Date('2027-04-01T12:00:00Z');
const after = (ms: number) => new Date(CANCELLED_AT.getTime() + ms);

/** A class with its seats taken by `seated` and `queued` waiting, in that order. */
const fullClass = async (capacity: number, queued: number) => {
  const sessionId = await scheduleClass(outbox.api, studio, START, capacity);
  const clients = await addClients(outbox.api, studio, capacity + queued);
  const seated = [];
  for (const client of clients.slice(0, capacity)) {
    const { body } = await takeSeat(client.caller, sessionId).expect(201);
    seated.push({ ...client, bookingId: body.id as string });
  }
  const waiting = clients.slice(capacity);
  for (const client of waiting) {
    await joinQueue(client.caller, sessionId).expect(201);
  }
  return { sessionId, seated, waiting };
};

type Seated = Awaited<ReturnType<typeof fullClass>>['seated'][number];

const cancelSeat = ({ caller, bookingId }: Seated) => caller.post(`/bookings/${bookingId}/cancel`);

const offersTo = async (clientId: string) =>
  outbox.channel.to(await emailOf(outbox.api, clientId)).filter((sent) => sent.subject.startsWith('A seat'));

describe('RF-10 joining the waitlist', () => {
  it('answers 422 CLASS_NOT_FULL with a free seat, then gives positions in order and 409 to a repeat', async () => {
    const sessionId = await scheduleClass(outbox.api, studio, START, 2);
    const [a, b, c, d] = await addClients(outbox.api, studio, 4);
    await takeSeat(a.caller, sessionId).expect(201);
    expect((await joinQueue(c.caller, sessionId).expect(422)).body.code).toBe('CLASS_NOT_FULL');
    await takeSeat(b.caller, sessionId).expect(201);

    expect((await joinQueue(c.caller, sessionId).expect(201)).body.position).toBe(1);
    expect((await joinQueue(d.caller, sessionId).expect(201)).body.position).toBe(2);
    expect((await joinQueue(c.caller, sessionId).expect(409)).body.code).toBe('ALREADY_IN_WAITLIST');
    expect((await joinQueue(a.caller, sessionId).expect(409)).body.code).toBe('ALREADY_ENROLLED');
  });

  it('gives different positions to simultaneous joins', async () => {
    const { sessionId } = await fullClass(2, 0);
    const clients = await addClients(outbox.api, studio, 5);

    const responses = await Promise.all(clients.map(({ caller }) => joinQueue(caller, sessionId)));

    expect(responses.map((response) => response.body.position).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('refuses a class that already started', async () => {
    const { sessionId } = await fullClass(2, 0);
    const [late] = await addClients(outbox.api, studio, 1);
    outbox.api.clock.set(START);

    expect((await joinQueue(late.caller, sessionId).expect(422)).body.code).toBe('CLASS_ALREADY_STARTED');
  });
});

describe('RF-11 offers', () => {
  it('offers a cancelled seat to the first for 30 minutes, then to the second', async () => {
    const { sessionId, seated, waiting } = await fullClass(2, 2);
    const [first, second] = waiting;
    outbox.api.clock.set(CANCELLED_AT);
    await cancelSeat(seated[0]).expect(200);
    await outbox.worker.runOnce();
    expect(await offersTo(first.id)).toHaveLength(1);

    outbox.api.clock.set(after(30 * MINUTE - 1));
    await outbox.worker.runOnce();
    expect(await queueStatus(outbox.api, sessionId, first.id)).toBe('offered');
    expect(await offersTo(second.id)).toHaveLength(0);

    outbox.api.clock.set(after(30 * MINUTE));
    await outbox.worker.runOnce();
    await outbox.worker.runOnce();
    expect(await queueStatus(outbox.api, sessionId, first.id)).toBe('expired');
    expect(await queueStatus(outbox.api, sessionId, second.id)).toBe('offered');
    expect(await offersTo(second.id)).toHaveLength(1);

    expect((await accept(first.caller, sessionId).expect(422)).body.code).toBe('OFFER_EXPIRED');
    await accept(second.caller, sessionId).expect(201);
    expect(await seatsOf(outbox.api, sessionId)).toEqual({ taken: 2, held: 0 });
  });

  it('holds the offered seat: only the invited client takes it', async () => {
    const { sessionId, seated, waiting } = await fullClass(2, 2);
    const [walkIn] = await addClients(outbox.api, studio, 1);
    outbox.api.clock.set(CANCELLED_AT);
    await cancelSeat(seated[0]).expect(200);

    expect((await takeSeat(walkIn.caller, sessionId).expect(409)).body.code).toBe('CLASS_FULL');
    expect((await accept(waiting[1].caller, sessionId).expect(409)).body.code).toBe('NO_ACTIVE_OFFER');
    await accept(await outbox.api.as(studio.adminId), sessionId).expect(403);
    await accept(waiting[0].caller, sessionId).expect(201);
    expect(await seatsOf(outbox.api, sessionId)).toEqual({ taken: 2, held: 0 });
  });

  it('refuses a late acceptance before the expiry job ran, and a walk-in does not jump the queue', async () => {
    const { sessionId, seated, waiting } = await fullClass(2, 2);
    const [walkIn] = await addClients(outbox.api, studio, 1);
    outbox.api.clock.set(CANCELLED_AT);
    await cancelSeat(seated[0]).expect(200);
    outbox.api.clock.set(after(31 * MINUTE));

    expect((await accept(waiting[0].caller, sessionId).expect(422)).body.code).toBe('OFFER_EXPIRED');
    expect((await takeSeat(walkIn.caller, sessionId).expect(409)).body.code).toBe('CLASS_FULL');
    await outbox.worker.runOnce();
    expect(await queueStatus(outbox.api, sessionId, waiting[1].id)).toBe('offered');
  });

  it('ends an offer when the class starts, if that is sooner than 30 minutes', async () => {
    const { sessionId, seated, waiting } = await fullClass(2, 1);
    outbox.api.clock.set(new Date(Date.parse(START) - 10 * MINUTE));
    await cancelSeat(seated[0]).expect(200);
    outbox.api.clock.set(START);

    expect((await accept(waiting[0].caller, sessionId).expect(422)).body.code).toBe('OFFER_EXPIRED');
  });

  it('skips a blocked client, who keeps the place and cannot join or accept', async () => {
    const { sessionId, seated, waiting } = await fullClass(2, 2);
    const [blocked, next] = waiting;
    // Three late cancellations in other classes, before a seat of this one opens.
    const others = [];
    for (const day of ['02', '03', '04']) {
      const other = await scheduleClass(outbox.api, studio, `2027-04-${day}T11:00:00+01:00`, 2);
      const { body } = await takeSeat(blocked.caller, other).expect(201);
      others.push({ day, bookingId: body.id as string });
    }
    for (const { day, bookingId } of others) {
      outbox.api.clock.set(`2027-04-${day}T08:00:00+01:00`);
      await blocked.caller.post(`/bookings/${bookingId}/cancel`).expect(200);
    }
    outbox.api.clock.set('2027-04-04T12:00:00+01:00');

    await cancelSeat(seated[0]).expect(200);

    expect(await queueStatus(outbox.api, sessionId, blocked.id)).toBe('waiting');
    expect(await queueStatus(outbox.api, sessionId, next.id)).toBe('offered');
    expect((await joinQueue(blocked.caller, sessionId).expect(403)).body.code).toBe('CLIENT_SUSPENDED');
    expect((await accept(blocked.caller, sessionId).expect(403)).body.code).toBe('CLIENT_SUSPENDED');
  });
});

describe('accept, expiry and another cancellation at once', () => {
  it.each([
    ['a millisecond before the offer ends', 30 * MINUTE - 1],
    ['the instant the offer ends', 30 * MINUTE],
  ])('never oversells or loses a seat, %s', async (_when, elapsed) => {
    const { sessionId, seated, waiting } = await fullClass(2, 3);
    outbox.api.clock.set(CANCELLED_AT);
    await cancelSeat(seated[0]).expect(200);
    outbox.api.clock.set(after(elapsed));

    const [accepted, cancelled] = await Promise.all([
      accept(waiting[0].caller, sessionId),
      cancelSeat(seated[1]),
      outbox.worker.runOnce(),
    ]);
    await outbox.worker.runOnce();

    expect(cancelled.status).toBe(200);
    const inTime = elapsed < 30 * MINUTE;
    expect(accepted.body.code ?? accepted.status).toBe(inTime ? 201 : 'OFFER_EXPIRED');
    // Two seats were freed: each is either taken or on offer to someone.
    expect(await seatsOf(outbox.api, sessionId)).toEqual(inTime ? { taken: 1, held: 1 } : { taken: 0, held: 2 });
    expect(await queueStatus(outbox.api, sessionId, waiting[1].id)).toBe('offered');
  });
});
