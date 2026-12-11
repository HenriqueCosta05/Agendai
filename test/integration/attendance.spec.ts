import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApi, type Api, type Caller } from './support/api.js';
import { NOW } from './support/clock.js';
import { addProfessional, bookingFor, seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let studio: Studio;
let client: Caller;
let professional: Caller;

beforeAll(async () => {
  api = await startApi();
});

afterAll(() => api.close());

beforeEach(async () => {
  api.clock.set(NOW);
  studio = await seedTenant(api.db);
  client = await api.as(studio.clientId);
  professional = await api.as(studio.professional.userId);
});

const startOf = (date: string) => new Date(`${date}T09:00:00+01:00`);

const book = async (date: string) => {
  const { body } = await client.book(bookingFor(studio, startOf(date).toISOString())).expect(201);
  return { id: body.id as string, startsAt: startOf(date) };
};

const mark = (caller: Caller, id: string, status: 'completed' | 'no_show') =>
  caller.patch(`/bookings/${id}/attendance`, { status });

const lateCancel = async (booking: { id: string; startsAt: Date }) => {
  api.clock.set(new Date(booking.startsAt.getTime() - 3 * 3_600_000));
  await client.post(`/bookings/${booking.id}/cancel`).expect(200);
};

describe('RF-14 attendance', () => {
  it('answers 422 before the start and accepts from the start on, correction included', async () => {
    const booking = await book('2027-04-05');
    api.clock.set(new Date(booking.startsAt.getTime() - 1));
    expect((await mark(professional, booking.id, 'no_show').expect(422)).body.code).toBe('ATTENDANCE_TOO_EARLY');

    api.clock.set(booking.startsAt);
    expect((await mark(professional, booking.id, 'no_show').expect(200)).body.status).toBe('no_show');
    expect((await mark(professional, booking.id, 'completed').expect(200)).body.status).toBe('completed');
  });

  it('answers 403 to another professional, to the admin and to the client, and 404 to another tenant', async () => {
    const booking = await book('2027-04-05');
    api.clock.set(booking.startsAt);
    const colleague = await addProfessional(api.db, studio.tenantId, studio.unitId);
    const foreign = await api.as((await seedTenant(api.db)).professional.userId);

    expect((await mark(await api.as(colleague.userId), booking.id, 'no_show').expect(403)).body.code).toBe('FORBIDDEN');
    await mark(await api.as(studio.adminId), booking.id, 'no_show').expect(403);
    await mark(client, booking.id, 'no_show').expect(403);
    await mark(foreign, booking.id, 'no_show').expect(404);
  });

  it('refuses a cancelled booking', async () => {
    const booking = await book('2027-04-05');
    await lateCancel(booking);
    api.clock.set(booking.startsAt);

    expect((await mark(professional, booking.id, 'completed').expect(409)).body.code).toBe('BOOKING_NOT_MARKABLE');
  });
});

describe('RF-15 suspension', () => {
  const next = () => bookingFor(studio, startOf('2027-04-20').toISOString());

  it('blocks new bookings for 7 days from the third absence, and says until when', async () => {
    const [first, second, third, kept] = [
      await book('2027-04-05'),
      await book('2027-04-06'),
      await book('2027-04-07'),
      await book('2027-04-08'),
    ];
    await lateCancel(first);
    api.clock.set(second.startsAt);
    await mark(professional, second.id, 'no_show').expect(200);
    await lateCancel(third);
    const until = new Date(api.clock.now().getTime() + 7 * 86_400_000);

    const response = await client.book(next()).expect(403);

    expect(response.body).toMatchObject({ code: 'CLIENT_SUSPENDED', suspendedUntil: until.toISOString() });
    expect(response.body.detail).toContain(until.toISOString());
    const admin = await api.as(studio.adminId);
    await admin.book({ ...next(), clientId: studio.clientId }).expect(403);
    await admin.book({ ...next(), clientId: studio.otherClientId }).expect(201);
    const moved = { startsAt: startOf('2027-04-21').toISOString() };
    await client.patch(`/bookings/${kept.id}/reschedule`, moved).expect(200);

    api.clock.set(new Date(until.getTime() - 1));
    await client.book(bookingFor(studio, startOf('2027-04-22').toISOString())).expect(403);
    api.clock.set(until);
    await client.book(bookingFor(studio, startOf('2027-04-22').toISOString())).expect(201);
  });

  it('lifts the block when the professional corrects an absence', async () => {
    const bookings = [await book('2027-04-05'), await book('2027-04-06'), await book('2027-04-07')];
    for (const booking of bookings) {
      api.clock.set(booking.startsAt);
      await mark(professional, booking.id, 'no_show').expect(200);
    }
    await client.book(next()).expect(403);

    await mark(professional, bookings[0].id, 'completed').expect(200);

    await client.book(next()).expect(201);
  });
});
