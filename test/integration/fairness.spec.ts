import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { outboxEvents } from '../../src/shared/database/schema.js';
import { NOW } from './support/clock.js';
import { addClients, joinQueue, queueStatus, scheduleClass, takeSeat } from './support/classes.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';
import { emailOf, startOutbox } from './support/outbox.js';

let outbox: Awaited<ReturnType<typeof startOutbox>>;
let busy: Studio;
let quiet: Studio;

beforeAll(async () => {
  outbox = await startOutbox();
});

afterAll(() => outbox.api.close());

beforeEach(async () => {
  outbox.api.clock.set(NOW);
  await outbox.api.db.delete(outboxEvents);
  outbox.channel.sent = [];
  busy = await seedTenant(outbox.api.db);
  quiet = await seedTenant(outbox.api.db);
});

const START = '2027-04-05T09:00:00+01:00';

// 150 events older than anything the other tenant has, more than one pass can take.
const backlog = () =>
  outbox.api.db.insert(outboxEvents).values(
    Array.from({ length: 150 }, () => ({
      tenantId: busy.tenantId,
      type: 'booking.reminder',
      aggregateId: busy.serviceId,
      payload: {},
      dueAt: NOW,
    })),
  );

describe('one tenant with a backlog', () => {
  it("does not delay another tenant's reminder past the next pass", async () => {
    await backlog();
    const client = await outbox.api.as(quiet.clientId);
    await client.book(bookingFor(quiet, START)).expect(201);
    outbox.api.clock.set(new Date(Date.parse(START) - 24 * 3_600_000));

    await outbox.worker.runOnce();

    expect(outbox.channel.to(await emailOf(outbox.api, quiet.clientId))).toHaveLength(1);
  });

  it('does not delay the expiry of an offer, not even behind its own backlog', async () => {
    const sessionId = await scheduleClass(outbox.api, busy, START, 2);
    const [a, b, first, second] = await addClients(outbox.api, busy, 4);
    const { body } = await takeSeat(a.caller, sessionId).expect(201);
    await takeSeat(b.caller, sessionId).expect(201);
    await joinQueue(first.caller, sessionId).expect(201);
    await joinQueue(second.caller, sessionId).expect(201);
    outbox.api.clock.set('2027-04-01T12:00:00Z');
    await a.caller.post(`/bookings/${body.id}/cancel`).expect(200);
    await backlog();
    outbox.api.clock.set('2027-04-01T12:30:00Z');

    await outbox.worker.runOnce();

    expect(await queueStatus(outbox.api, sessionId, second.id)).toBe('offered');
  });
});
