import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { NOW, startApi, type Api, type Caller } from './support/api.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let studio: Studio;
let admin: Caller;
let client: Caller;

beforeAll(async () => {
  api = await startApi();
  studio = await seedTenant(api.db);
  admin = await api.as(studio.adminId);
  client = await api.as(studio.clientId);
});

afterAll(() => api.close());

const iso = (date: string, hour: string) => `${date}T${hour}:00+01:00`;

const create = async (caller: Caller, date: string, hour: string, clientId?: string) => {
  const response = await caller.book({ ...bookingFor(studio, iso(date, hour)), clientId }).expect(201);
  return response.body as { id: string; startsAt: string; endsAt: string };
};

const moveTo = (caller: Caller, id: string, startsAt: string) =>
  caller.patch(`/bookings/${id}/reschedule`, { startsAt });

describe('RF-06 reschedule', () => {
  it('moves a booking and keeps its length', async () => {
    const booking = await create(client, '2027-04-05', '09:00');

    const response = await moveTo(client, booking.id, iso('2027-04-05', '11:00')).expect(200);

    expect(response.body).toMatchObject({
      startsAt: iso('2027-04-05', '11:00'),
      endsAt: iso('2027-04-05', '11:50'),
    });
  });

  it('answers 409 for a taken time and leaves the original untouched', async () => {
    const booking = await create(client, '2027-04-06', '09:00');
    await create(client, '2027-04-06', '10:00');

    const response = await moveTo(client, booking.id, iso('2027-04-06', '10:00')).expect(409);

    expect(response.body.code).toBe('SLOT_TAKEN');
    expect((await client.get(`/bookings/${booking.id}`).expect(200)).body).toEqual(booking);
  });

  it('refuses a time off the grid or outside the window', async () => {
    const booking = await create(client, '2027-04-07', '09:00');

    expect((await moveTo(client, booking.id, iso('2027-04-07', '09:30'))).body.code).toBe('OUTSIDE_SCHEDULE');
    expect((await moveTo(client, booking.id, iso('2027-06-30', '09:00'))).body.code).toBe('OUTSIDE_BOOKING_WINDOW');
  });
});

const minutesBefore = (startsAt: string, minutes: number) => new Date(Date.parse(startsAt) - minutes * 60_000);

describe('RF-06 notice for rescheduling', () => {
  afterEach(() => api.clock.set(NOW));

  it.each([
    ['2027-04-19', '12h01', 12 * 60 + 1, 200],
    ['2027-04-20', 'exactly 12h', 12 * 60, 200],
    ['2027-04-21', '11h59', 12 * 60 - 1, 409],
  ])('answers a client on %s, %s before the start', async (date, _notice, minutes, status) => {
    const booking = await create(client, date, '09:00');
    api.clock.set(minutesBefore(booking.startsAt, minutes));

    const response = await moveTo(client, booking.id, iso(date, '11:00'));

    expect(response.status).toBe(status);
    expect(response.body.code).toBe(status === 409 ? 'BOOKING_NOT_RESCHEDULABLE' : undefined);
  });

  it('does not let a client move a late booking away and then cancel it free', async () => {
    const booking = await create(client, '2027-04-22', '09:00');
    api.clock.set(minutesBefore(booking.startsAt, 2 * 60));

    await moveTo(client, booking.id, iso('2027-05-03', '09:00')).expect(409);

    expect((await client.post(`/bookings/${booking.id}/cancel`).expect(200)).body.status).toBe('late_cancel');
  });

  it('lets an admin move a booking at any time before it starts', async () => {
    const booking = await create(client, '2027-04-23', '09:00');
    api.clock.set(minutesBefore(booking.startsAt, 1));

    await moveTo(admin, booking.id, iso('2027-04-26', '09:00')).expect(200);
  });
});

const range = 'from=2027-04-08T00:00:00Z&to=2027-04-09T00:00:00Z';

const idsSeenBy = async (userId: string) => {
  const caller = await api.as(userId);
  const response = await caller.get(`/bookings?${range}`).expect(200);
  return (response.body as { id: string }[]).map((booking) => booking.id);
};

describe('RF-07 who sees what', () => {
  it('shows an admin all, a client their own and a professional their agenda', async () => {
    const mine = await create(client, '2027-04-08', '09:00');
    const theirs = await create(admin, '2027-04-08', '10:00', studio.otherClientId);
    const colleague = await seedTenant(api.db);

    expect(await idsSeenBy(studio.adminId)).toEqual([mine.id, theirs.id]);
    expect(await idsSeenBy(studio.clientId)).toEqual([mine.id]);
    expect(await idsSeenBy(studio.professional.userId)).toEqual([mine.id, theirs.id]);
    expect(await idsSeenBy(colleague.professional.userId)).toEqual([]);
  });

  it('pages the list in order, and refuses a page above 100', async () => {
    const first = await create(client, '2027-04-14', '09:00');
    const second = await create(client, '2027-04-14', '10:00');
    const day = '/bookings?from=2027-04-14T00:00:00Z&to=2027-04-15T00:00:00Z';
    const page = async (query: string) => (await admin.get(`${day}${query}`).expect(200)).body as { id: string }[];

    expect((await page('&limit=1')).map((booking) => booking.id)).toEqual([first.id]);
    expect((await page('&limit=1&offset=1')).map((booking) => booking.id)).toEqual([second.id]);
    expect(await page('&offset=2')).toEqual([]);
    await admin.get(`${day}&limit=101`).expect(400);
  });

  it('does not let a professional reschedule', async () => {
    const booking = await create(client, '2027-04-13', '09:00');
    const professional = await api.as(studio.professional.userId);

    await moveTo(professional, booking.id, iso('2027-04-13', '10:00')).expect(403);
  });

  it("answers 404 for another client's booking", async () => {
    const theirs = await create(admin, '2027-04-09', '09:00', studio.otherClientId);

    await client.get(`/bookings/${theirs.id}`).expect(404);
    await moveTo(client, theirs.id, iso('2027-04-09', '10:00')).expect(404);
  });
});

describe('RNF-04 reading and rescheduling isolation', () => {
  it('hides a booking from every role of another tenant', async () => {
    const booking = await create(client, '2027-04-12', '09:00');
    const other = await seedTenant(api.db);

    for (const userId of [other.adminId, other.clientId]) {
      const caller = await api.as(userId);
      await caller.get(`/bookings/${booking.id}`).expect(404);
      await moveTo(caller, booking.id, iso('2027-04-12', '10:00')).expect(404);
    }
    await (await api.as(other.professional.userId)).get(`/bookings/${booking.id}`).expect(404);
    const list = await (await api.as(other.adminId)).get('/bookings?from=2027-04-12T00:00:00Z&to=2027-04-13T00:00:00Z');
    expect(list.body).toEqual([]);
  });
});
