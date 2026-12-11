import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OUTBOX_QUEUE } from '../../src/features/outbox/queues.js';
import { outboxEvents } from '../../src/shared/database/schema.js';
import type { Caller } from './support/api.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';
import { abandonActiveJobs, emailOf, eventsOf, skipBackoff, startOutbox } from './support/outbox.js';

let outbox: Awaited<ReturnType<typeof startOutbox>>;
let studio: Studio;
let client: Caller;
let email: string;
let day = 1;

beforeAll(async () => {
  outbox = await startOutbox();
  studio = await seedTenant(outbox.api.db);
  client = await outbox.api.as(studio.clientId);
  email = await emailOf(outbox.api, studio.clientId);
});

afterAll(() => outbox.api.close());

// Each test books another day and starts with only that booking's 24 hour reminder due.
const dueReminder = async () => {
  day += 1;
  const startsAt = `2027-04-0${day}T09:00:00+01:00`;
  outbox.api.clock.set('2027-03-22T00:00:00Z');
  const { body } = await client.book(bookingFor(studio, startsAt)).expect(201);
  await outbox.api.db.execute(sql`DELETE FROM pgboss.job`);
  outbox.api.clock.set(new Date(Date.parse(startsAt) - 24 * 3_600_000));
  const reminder = async () => (await eventsOf(outbox.api, studio.tenantId, body.id))[0];
  return { reminder };
};

beforeEach(async () => {
  await outbox.api.db.delete(outboxEvents);
  Object.assign(outbox.channel, { sent: [], attempts: 0, failure: undefined });
});

describe('RNF-06 retries and dead letter', () => {
  it('tries 5 times, waiting longer each time, then keeps the event as failed', async () => {
    const { reminder } = await dueReminder();
    outbox.channel.failure = 'before-send';

    const waits: number[] = [];
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await outbox.worker.runOnce();
      const { rows } = await outbox.api.db.execute<{ seconds: string }>(
        sql`SELECT extract(epoch FROM start_after - now()) AS seconds FROM pgboss.job WHERE state = 'retry'`,
      );
      waits.push(...rows.map((row) => Number(row.seconds)));
      await skipBackoff(outbox.api);
    }
    await outbox.worker.runOnce();

    expect(outbox.channel.attempts).toBe(5);
    expect(waits).toHaveLength(4);
    expect(waits[3]).toBeGreaterThan(waits[0] * 2);
    expect(await reminder()).toMatchObject({ status: 'failed', attempts: 5, lastError: 'Error: refused [address]' });
  });

  it('delivers once when a worker dies holding the job before sending', async () => {
    const { reminder } = await dueReminder();
    const event = await reminder();
    // A worker that takes the job and is killed: it never completes nor fails it.
    await outbox.api.db.update(outboxEvents).set({ dispatchedAt: outbox.api.clock.now() });
    await outbox.queue.send(OUTBOX_QUEUE, { eventId: event.id, tenantId: studio.tenantId });
    expect(await outbox.queue.fetch(OUTBOX_QUEUE)).toHaveLength(1);

    await outbox.worker.runOnce();
    expect(outbox.channel.to(email)).toHaveLength(0);
    await abandonActiveJobs(outbox.api);
    await outbox.queue.supervise(OUTBOX_QUEUE);
    await skipBackoff(outbox.api);
    await outbox.worker.runOnce();

    expect(outbox.channel.to(email).map((notification) => notification.id)).toEqual([event.id]);
    expect((await reminder()).status).toBe('processed');
  });

  it('sends nothing again when a delivered event comes back, deduplicated by its id', async () => {
    const { reminder } = await dueReminder();
    await outbox.worker.runOnce();

    await outbox.queue.send(OUTBOX_QUEUE, { eventId: (await reminder()).id, tenantId: studio.tenantId });
    await outbox.worker.runOnce();

    expect(outbox.channel.to(email)).toHaveLength(1);
  });

  it('can send twice, with the same id, if it fails after the message left and before the record', async () => {
    const { reminder } = await dueReminder();
    outbox.channel.failure = 'after-send';
    await outbox.worker.runOnce();
    outbox.channel.failure = undefined;
    await skipBackoff(outbox.api);

    await outbox.worker.runOnce();

    const { id, status } = await reminder();
    expect(status).toBe('processed');
    expect(outbox.channel.to(email).map((notification) => notification.id)).toEqual([id, id]);
  });

  it("does not deliver an event under another tenant's id", async () => {
    const { reminder } = await dueReminder();
    const other = await seedTenant(outbox.api.db);
    const event = await reminder();
    await outbox.api.db.update(outboxEvents).set({ dispatchedAt: outbox.api.clock.now() });

    await outbox.queue.send(OUTBOX_QUEUE, { eventId: event.id, tenantId: other.tenantId });
    await outbox.worker.runOnce();

    expect(outbox.channel.sent).toHaveLength(0);
    expect((await reminder()).status).toBe('pending');
  });
});
