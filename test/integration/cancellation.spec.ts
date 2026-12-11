import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookings } from '../../src/shared/database/schema.js';
import type { Caller } from './support/api.js';
import { NOW } from './support/clock.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';
import { emailOf, eventsOf, startOutbox } from './support/outbox.js';

let outbox: Awaited<ReturnType<typeof startOutbox>>;
let studio: Studio;
let client: Caller;
let admin: Caller;

beforeAll(async () => {
  outbox = await startOutbox();
  studio = await seedTenant(outbox.api.db);
  client = await outbox.api.as(studio.clientId);
  admin = await outbox.api.as(studio.adminId);
});

afterAll(() => outbox.api.close());

beforeEach(() => {
  outbox.api.clock.set(NOW);
  outbox.channel.sent = [];
});

const MINUTE = 60_000;
const startOf = (date: string, hour = '09') => new Date(`${date}T${hour}:00:00+01:00`);

const book = async (date: string, hour = '09') => {
  const startsAt = startOf(date, hour);
  const { body } = await client.book(bookingFor(studio, startsAt.toISOString())).expect(201);
  return { id: body.id as string, startsAt };
};

const cancelAt = (caller: Caller, booking: { id: string; startsAt: Date }, minutesBefore: number) => {
  outbox.api.clock.set(new Date(booking.startsAt.getTime() - minutesBefore * MINUTE));
  return caller.post(`/bookings/${booking.id}/cancel`);
};

const absenceOf = async (id: string) => {
  const [row] = await outbox.api.db.select().from(bookings).where(eq(bookings.id, id));
  return row.absenceAt;
};

describe('RF-13 cancellation policy', () => {
  it('records an absence at 11h59 before, and none at 12h01 or exactly 12h', async () => {
    const [late, early, exact] = [await book('2027-04-01'), await book('2027-04-02'), await book('2027-04-03')];

    expect((await cancelAt(client, late, 11 * 60 + 59).expect(200)).body.status).toBe('late_cancel');
    expect((await cancelAt(client, early, 12 * 60 + 1).expect(200)).body.status).toBe('cancelled');
    expect((await cancelAt(client, exact, 12 * 60).expect(200)).body.status).toBe('cancelled');

    expect(await absenceOf(late.id)).not.toBeNull();
    expect(await absenceOf(early.id)).toBeNull();
    expect(await absenceOf(exact.id)).toBeNull();
  });

  it('never counts a cancellation by the admin, and answers a repeat with the same booking', async () => {
    const booking = await book('2027-04-04');

    expect((await cancelAt(admin, booking, 30).expect(200)).body.status).toBe('cancelled');
    expect((await cancelAt(client, booking, 20).expect(200)).body.status).toBe('cancelled');
    expect(await absenceOf(booking.id)).toBeNull();
  });

  it('frees the time and refuses to cancel what already started', async () => {
    const booking = await book('2027-04-05');
    await cancelAt(client, booking, 3 * 60).expect(200);
    await client.book(bookingFor(studio, booking.startsAt.toISOString())).expect(201);

    const next = await book('2027-04-06');
    const response = await cancelAt(client, next, 0).expect(409);
    expect(response.body.code).toBe('BOOKING_NOT_CANCELLABLE');
  });

  it("keeps a client to their own booking, and answers 404 to another tenant and 403 to a professional", async () => {
    const booking = await book('2027-04-07');
    const stranger = await outbox.api.as(studio.otherClientId);
    const foreign = await outbox.api.as((await seedTenant(outbox.api.db)).adminId);
    const professional = await outbox.api.as(studio.professional.userId);

    await stranger.post(`/bookings/${booking.id}/cancel`).expect(404);
    await foreign.post(`/bookings/${booking.id}/cancel`).expect(404);
    await professional.post(`/bookings/${booking.id}/cancel`).expect(403);
  });
});

describe('RF-12 cancellation and reminders', () => {
  it('sends no reminder for a cancelled booking', async () => {
    const booking = await book('2027-04-08');
    await cancelAt(client, booking, 48 * 60).expect(200);

    for (const hours of [24, 2]) {
      outbox.api.clock.set(new Date(booking.startsAt.getTime() - hours * 60 * MINUTE));
      await outbox.worker.runOnce();
    }

    expect(outbox.channel.to(await emailOf(outbox.api, studio.clientId))).toEqual([]);
    const events = await eventsOf(outbox.api, studio.tenantId, booking.id);
    expect(events.map((event) => event.status)).toEqual(['cancelled', 'cancelled']);
  });

  it('makes a cancellation wait for a reminder already being sent, so none leaves after it', async () => {
    const booking = await book('2027-04-09');
    outbox.api.clock.set(new Date(booking.startsAt.getTime() - 24 * 60 * MINUTE));
    let release = () => {};
    outbox.channel.hold = new Promise((resolve) => (release = resolve));
    const attempts = outbox.channel.attempts;
    const delivering = outbox.worker.runOnce();
    await vi.waitFor(() => expect(outbox.channel.attempts).toBe(attempts + 1));

    let answered = false;
    const cancelling = client.post(`/bookings/${booking.id}/cancel`).then((response) => {
      answered = true;
      return response;
    });
    const blocked = sql`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE wait_event_type = 'Lock'`;
    await vi.waitFor(async () => expect((await outbox.api.db.execute(blocked)).rows[0].waiting).toBeGreaterThan(0));
    expect(answered).toBe(false);

    release();
    outbox.channel.hold = undefined;
    await delivering;
    expect((await cancelling).status).toBe(200);
  });
});

describe('bookings without a service', () => {
  // A row from before services were recorded can only be made with the trigger off.
  const addOld = (hour: string) =>
    outbox.api.db.transaction(async (tx) => {
      await tx.execute(sql`ALTER TABLE bookings DISABLE TRIGGER bookings_service_required`);
      const [{ id }] = await tx
        .insert(bookings)
        .values({
          tenantId: studio.tenantId,
          professionalId: studio.professional.id,
          clientId: studio.clientId,
          period: `[2027-05-04T${hour}:00Z,2027-05-04T${hour}:30Z)`,
          status: 'confirmed',
          idempotencyKey: randomUUID(),
        })
        .returning({ id: bookings.id });
      await tx.execute(sql`ALTER TABLE bookings ENABLE TRIGGER bookings_service_required`);
      return id;
    });

  it('can be cancelled late, and take no attendance record', async () => {
    const [late, kept] = [await addOld('09'), await addOld('11')];

    outbox.api.clock.set('2027-05-04T08:00:00Z');
    expect((await client.post(`/bookings/${late}/cancel`).expect(200)).body.status).toBe('late_cancel');

    outbox.api.clock.set('2027-05-04T12:00:00Z');
    const professional = await outbox.api.as(studio.professional.userId);
    const response = await professional.patch(`/bookings/${kept}/attendance`, { status: 'no_show' }).expect(409);
    expect(response.body.code).toBe('BOOKING_NOT_MARKABLE');
  });
});
