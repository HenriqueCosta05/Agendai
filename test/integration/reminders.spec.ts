import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bookings, outboxEvents } from '../../src/shared/database/schema.js';
import type { Caller } from './support/api.js';
import { NOW } from './support/clock.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';
import { emailOf, eventsOf, startOutbox } from './support/outbox.js';

let outbox: Awaited<ReturnType<typeof startOutbox>>;
let studio: Studio;
let client: Caller;
let email: string;

beforeAll(async () => {
  outbox = await startOutbox();
  studio = await seedTenant(outbox.api.db);
  client = await outbox.api.as(studio.clientId);
  email = await emailOf(outbox.api, studio.clientId);
});

afterAll(() => outbox.api.close());

beforeEach(async () => {
  outbox.api.clock.set(NOW);
  outbox.channel.sent = [];
});

const HOUR = 3_600_000;

const book = async (date: string, hour = '09') => {
  const startsAt = `${date}T${hour}:00:00+01:00`;
  const { body } = await client.book(bookingFor(studio, startsAt)).expect(201);
  return { id: body.id as string, startsAt: new Date(startsAt) };
};

const runAt = async (instant: Date, hoursBefore: number) => {
  outbox.api.clock.set(new Date(instant.getTime() - hoursBefore * HOUR));
  await outbox.worker.runOnce();
};

const statusesOf = async (id: string) =>
  (await eventsOf(outbox.api, studio.tenantId, id)).map((event) => event.status);

describe('RF-12 reminders', () => {
  it('sends one 24 hours and one 2 hours before, and not a moment earlier', async () => {
    const booking = await book('2027-04-05');

    outbox.api.clock.set(new Date(booking.startsAt.getTime() - 24 * HOUR - 1));
    await outbox.worker.runOnce();
    expect(outbox.channel.to(email)).toHaveLength(0);

    await runAt(booking.startsAt, 24);
    expect(outbox.channel.to(email)).toHaveLength(1);
    await runAt(booking.startsAt, 2);
    expect(outbox.channel.to(email)).toHaveLength(2);
    expect(await statusesOf(booking.id)).toEqual(['processed', 'processed']);
  });

  it('sends nothing for a booking cancelled after the reminder was already queued', async () => {
    const booking = await book('2027-04-06');
    outbox.api.clock.set(new Date(booking.startsAt.getTime() - 24 * HOUR));
    await outbox.api.db.update(bookings).set({ status: 'cancelled' }).where(eq(bookings.id, booking.id));

    await outbox.worker.runOnce();

    expect(outbox.channel.to(email)).toHaveLength(0);
    expect((await statusesOf(booking.id))[0]).toBe('cancelled');
  });

  it('after a reschedule, reminds only of the new time', async () => {
    const booking = await book('2027-04-07');
    const moved = new Date('2027-04-09T10:00:00+01:00');
    await client.patch(`/bookings/${booking.id}/reschedule`, { startsAt: moved.toISOString() }).expect(200);

    await runAt(booking.startsAt, 2);
    expect(outbox.channel.to(email)).toHaveLength(0);

    await runAt(moved, 24);
    await runAt(moved, 2);
    const texts = outbox.channel.to(email).map((notification) => notification.text);
    expect(texts).toHaveLength(2);
    expect(texts.every((text) => text.includes('2027-04-09 at 10:00'))).toBe(true);
  });

  it('does not send the 24 hour reminder once the 2 hour one is due, as after an outage', async () => {
    const booking = await book('2027-04-10');

    await runAt(booking.startsAt, 1);

    expect(outbox.channel.to(email)).toHaveLength(1);
    expect(await statusesOf(booking.id)).toEqual(['cancelled', 'processed']);
  });
});

describe('RNF-06 events and the change they announce', () => {
  it('writes no event when the booking is refused', async () => {
    const booking = await book('2027-04-12');
    const before = await outbox.api.db.select().from(outboxEvents);

    await client.book(bookingFor(studio, booking.startsAt.toISOString())).expect(409);

    expect(await outbox.api.db.select().from(outboxEvents)).toHaveLength(before.length);
  });

  it('keeps the old reminders when a reschedule is refused', async () => {
    const first = await book('2027-04-13', '09');
    const second = await book('2027-04-13', '10');

    await client.patch(`/bookings/${second.id}/reschedule`, { startsAt: first.startsAt.toISOString() }).expect(409);

    expect(await statusesOf(second.id)).toEqual(['pending', 'pending']);
  });
});

describe('sends per tenant', () => {
  it('defers instead of failing once a tenant used up its hour', async () => {
    const booking = await book('2027-04-14');
    const now = new Date(booking.startsAt.getTime() - 24 * HOUR);
    const spent = Array.from({ length: 200 }, () => ({
      tenantId: studio.tenantId,
      type: 'booking.reminder',
      aggregateId: booking.id,
      payload: {},
      dueAt: now,
      processedAt: now,
      status: 'processed' as const,
    }));
    await outbox.api.db.insert(outboxEvents).values(spent);

    await runAt(booking.startsAt, 24);

    expect(outbox.channel.to(email)).toHaveLength(0);
    const [waiting] = await outbox.api.db
      .select()
      .from(outboxEvents)
      .where(and(eq(outboxEvents.aggregateId, booking.id), sql`${outboxEvents.payload} ->> 'lead' = '24h'`))
      .orderBy(desc(outboxEvents.dueAt));
    expect(waiting).toMatchObject({ status: 'pending', attempts: 0, dispatchedAt: null });
    expect(waiting.dueAt.getTime()).toBe(now.getTime() + 5 * 60_000);
  });
});
