import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bookings } from '../../src/shared/database/schema.js';
import { startApi, type Api, type Caller } from './support/api.js';
import { NOW } from './support/clock.js';
import { addClients, addGroupService, scheduleClass, seatsOf, takeSeat } from './support/classes.js';
import { addTimeOff, bookingFor, seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let studio: Studio;
let admin: Caller;
let client: Caller;

beforeAll(async () => {
  api = await startApi();
});

afterAll(() => api.close());

beforeEach(async () => {
  api.clock.set(NOW);
  studio = await seedTenant(api.db);
  admin = await api.as(studio.adminId);
  client = await api.as(studio.clientId);
});

const START = '2027-04-05T09:00:00+01:00';
const codes = (responses: { status: number; body: { code?: string } }[]) =>
  responses.map((response) => response.body.code ?? response.status).sort();

const classBody = async (startsAt = START) => ({
  professionalId: studio.professional.id,
  serviceId: await addGroupService(api, studio, 10),
  startsAt,
});

describe('RF-09 capacity under concurrency', () => {
  it('gives 10 seats to 30 simultaneous requests and 409 CLASS_FULL to the other 20', async () => {
    const sessionId = await scheduleClass(api, studio, START, 10);
    const clients = await addClients(api, studio, 30);

    const responses = await Promise.all(clients.map(({ caller }) => takeSeat(caller, sessionId)));

    expect(codes(responses)).toEqual([...Array(10).fill(201), ...Array(20).fill('CLASS_FULL')]);
    expect(await seatsOf(api, sessionId)).toEqual({ taken: 10, held: 0 });
  });

  it('is enforced by the database, even for a writer that skips every check', async () => {
    const sessionId = await scheduleClass(api, studio, START, 2);
    const clients = await addClients(api, studio, 3);
    await takeSeat(clients[0].caller, sessionId).expect(201);
    await takeSeat(clients[1].caller, sessionId).expect(201);
    const [seat] = await api.db.select().from(bookings).where(eq(bookings.classSessionId, sessionId));

    const write = api.db.insert(bookings).values({ ...seat, id: randomUUID(), clientId: clients[2].id });

    await expect(write).rejects.toMatchObject({ cause: { constraint: 'class_sessions_seats_within_capacity' } });
  });

  it('gives one client one seat, and repeats it for the same Idempotency-Key', async () => {
    const sessionId = await scheduleClass(api, studio, START, 5);
    const key = randomUUID();
    const first = await takeSeat(client, sessionId, key).expect(201);

    expect((await takeSeat(client, sessionId, key).expect(201)).body).toEqual(first.body);
    expect((await takeSeat(client, sessionId).expect(409)).body.code).toBe('ALREADY_ENROLLED');
    expect(await seatsOf(api, sessionId)).toEqual({ taken: 1, held: 0 });
    const other = await scheduleClass(api, studio, '2027-04-06T09:00:00+01:00', 5);
    expect((await takeSeat(client, other, key).expect(422)).body.code).toBe('IDEMPOTENCY_MISMATCH');
  });
});

describe('a professional is in one place at a time', () => {
  it('refuses an individual booking over a class, and a class over a booking or another class', async () => {
    await scheduleClass(api, studio, START, 5);

    expect((await client.book(bookingFor(studio, START)).expect(409)).body.code).toBe('SLOT_TAKEN');
    expect((await admin.post('/class-sessions', await classBody()).expect(409)).body.code).toBe('SLOT_TAKEN');

    await client.book(bookingFor(studio, '2027-04-05T10:00:00+01:00')).expect(201);
    const over = await classBody('2027-04-05T10:30:00+01:00');
    expect((await admin.post('/class-sessions', over).expect(409)).body.code).toBe('SLOT_TAKEN');
  });

  it('refuses a reschedule onto a class and keeps the booking where it was', async () => {
    await scheduleClass(api, studio, START, 5);
    const { body } = await client.book(bookingFor(studio, '2027-04-06T09:00:00+01:00')).expect(201);

    const response = await client.patch(`/bookings/${body.id}/reschedule`, { startsAt: START }).expect(409);

    expect(response.body.code).toBe('SLOT_TAKEN');
    expect((await client.get(`/bookings/${body.id}`).expect(200)).body.startsAt).toBe('2027-04-06T09:00:00+01:00');
  });

  it('lets exactly one of a class and a booking win the same instant', async () => {
    const body = await classBody();

    const responses = await Promise.all([admin.post('/class-sessions', body), client.book(bookingFor(studio, START))]);

    expect(codes(responses)).toEqual([201, 'SLOT_TAKEN']);
  });

  it('hides the time of a class from availability, even with no seat booked', async () => {
    await scheduleClass(api, studio, START, 5);

    const path = `/units/${studio.unitId}/availability?from=2027-04-05&to=2027-04-05&serviceId=${studio.serviceId}`;
    const { body } = await client.get(path).expect(200);

    expect(JSON.stringify(body)).not.toContain('09:00:00+01:00');
    expect(JSON.stringify(body)).toContain('10:00:00+01:00');
  });

  it('refuses a class during time off, in the past, or of a service for one person', async () => {
    await addTimeOff(api.db, studio, '2027-04-05T00:00:00+01:00', '2027-04-06T00:00:00+01:00');
    expect((await admin.post('/class-sessions', await classBody()).expect(422)).body.code).toBe('OUTSIDE_SCHEDULE');

    const past = await classBody('2027-03-01T09:00:00+00:00');
    expect((await admin.post('/class-sessions', past).expect(422)).body.code).toBe('OUTSIDE_BOOKING_WINDOW');
    const individual = { ...(await classBody()), serviceId: studio.serviceId };
    await admin.post('/class-sessions', individual).expect(404);
  });

  it('does not reschedule a seat', async () => {
    const sessionId = await scheduleClass(api, studio, START, 5);
    const { body } = await takeSeat(client, sessionId).expect(201);

    const moved = { startsAt: '2027-04-06T09:00:00+01:00' };
    const response = await client.patch(`/bookings/${body.id}/reschedule`, moved).expect(409);
    expect(response.body.code).toBe('BOOKING_NOT_RESCHEDULABLE');
  });
});

describe('class isolation and roles', () => {
  it("answers 404 for another tenant's class, professional, service or client", async () => {
    const sessionId = await scheduleClass(api, studio, START, 5);
    const other = await seedTenant(api.db);
    const stranger = await api.as(other.clientId);
    const strangerAdmin = await api.as(other.adminId);

    await takeSeat(stranger, sessionId).expect(404);
    await stranger.post(`/class-sessions/${sessionId}/waitlist`).expect(404);
    await stranger.post(`/class-sessions/${sessionId}/waitlist/accept`).expect(404);
    await strangerAdmin.post('/class-sessions', await classBody('2027-04-07T09:00:00+01:00')).expect(404);
    await admin.post(`/class-sessions/${sessionId}/bookings`, { clientId: other.clientId }).expect(404);
    const path = '/class-sessions?from=2027-04-05T00:00:00Z&to=2027-04-06T00:00:00Z';
    expect((await stranger.get(path).expect(200)).body).toEqual([]);
    expect((await client.get(path).expect(200)).body).toMatchObject([{ id: sessionId, seatsAvailable: 5 }]);
  });

  it('lets only admins schedule, keeps a client to their own seat and a professional out', async () => {
    const sessionId = await scheduleClass(api, studio, START, 5);
    const professional = await api.as(studio.professional.userId);

    await client.post('/class-sessions', await classBody('2027-04-07T09:00:00+01:00')).expect(403);
    await client.post(`/class-sessions/${sessionId}/bookings`, { clientId: studio.otherClientId }).expect(403);
    await takeSeat(professional, sessionId).expect(403);
    await admin.post(`/class-sessions/${sessionId}/bookings`, { clientId: studio.otherClientId }).expect(201);
    const seats = await api.db
      .select()
      .from(bookings)
      .where(and(eq(bookings.classSessionId, sessionId), eq(bookings.clientId, studio.otherClientId)));
    expect(seats).toHaveLength(1);
  });
});
