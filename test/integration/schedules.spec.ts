import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, schedules } from '../../src/shared/database/schema.js';
import { startApi, type Api, type Caller } from './support/api.js';
import { addProfessional, bookingFor, seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let studio: Studio;
let admin: Caller;
let client: Caller;
let path: string;

beforeAll(async () => {
  api = await startApi();
  studio = await seedTenant(api.db);
  admin = await api.as(studio.adminId);
  client = await api.as(studio.clientId);
  path = `/professionals/${studio.professional.id}`;
});

afterAll(() => api.close());

const startsOn = async (date: string) => {
  const query = `/units/${studio.unitId}/availability?from=${date}&to=${date}`;
  const response = await admin.get(query).expect(200);
  return (response.body[0].slots as { startsAt: string }[]).map((slot) => slot.startsAt.slice(11, 16));
};

// 2027-03-29 is a Monday.
const monday = (startTime: string, endTime: string) => ({ weekday: 1, startTime, endTime });
const block = (date: string, from: string, to: string) => ({
  startsAt: `${date}T${from}:00+01:00`,
  endsAt: `${date}T${to}:00+01:00`,
});

describe('weekly schedule', () => {
  it('replaces the week, and availability follows it', async () => {
    const windows = [monday('14:00', '16:00')];

    const response = await admin.put(`${path}/schedule`, { windows }).expect(200);

    expect(response.body).toEqual({ windows });
    expect((await admin.get(`${path}/schedule`).expect(200)).body).toEqual({ windows });
    expect(await startsOn('2027-03-29')).toEqual(['14:00', '15:00']);
    expect(await startsOn('2027-03-30')).toEqual([]);
  });

  it('clears the week with an empty list, and keeps the old one when refused', async () => {
    await admin.put(`${path}/schedule`, { windows: [] }).expect(200);
    expect(await startsOn('2027-03-29')).toEqual([]);

    await admin.put(`${path}/schedule`, { windows: [monday('09:00', '12:00')] }).expect(200);
    const overlapping = [monday('09:00', '12:00'), monday('11:00', '13:00')];
    await admin.put(`${path}/schedule`, { windows: overlapping }).expect(400);
    expect(await startsOn('2027-03-29')).toEqual(['09:00', '10:00', '11:00']);
  });
});

describe('time off', () => {
  it('blocks availability and bookings until it is removed', async () => {
    await admin.put(`${path}/schedule`, { windows: [monday('09:00', '12:00')] }).expect(200);

    const created = await admin.post(`${path}/time-off`, block('2027-04-05', '09:00', '10:00')).expect(201);

    expect(created.body).toMatchObject({ ...block('2027-04-05', '09:00', '10:00'), overlappingBookingIds: [] });
    expect(await startsOn('2027-04-05')).toEqual(['10:00', '11:00']);
    await client.book(bookingFor(studio, '2027-04-05T09:00:00+01:00')).expect(422);
    expect((await admin.get(`${path}/time-off`).expect(200)).body).toHaveLength(1);

    await admin.delete(`${path}/time-off/${created.body.id}`).expect(204);
    await admin.delete(`${path}/time-off/${created.body.id}`).expect(404);
    expect(await startsOn('2027-04-05')).toEqual(['09:00', '10:00', '11:00']);
  });

  it('reports the bookings inside it, without cancelling them', async () => {
    const booked = await client.book(bookingFor(studio, '2027-04-12T09:00:00+01:00')).expect(201);

    const created = await admin.post(`${path}/time-off`, block('2027-04-12', '09:00', '18:00')).expect(201);

    expect(created.body.overlappingBookingIds).toEqual([booked.body.id]);
    const [row] = await api.db.select().from(bookings).where(eq(bookings.id, booked.body.id));
    expect(row.status).toBe('confirmed');
  });

  it('never accepts a booking it does not report, when both arrive at once', async () => {
    const [booking, timeOff] = await Promise.all([
      client.book(bookingFor(studio, '2027-04-19T09:00:00+01:00')),
      admin.post(`${path}/time-off`, block('2027-04-19', '09:00', '10:00')),
    ]);

    expect(timeOff.status).toBe(201);
    const reported = booking.status === 201 ? [booking.body.id] : [];
    expect(timeOff.body.overlappingBookingIds).toEqual(reported);
  });
});

describe('who may use an agenda', () => {
  it('lets a professional read only their own, and write none', async () => {
    const colleague = await addProfessional(api.db, studio.tenantId, studio.unitId);
    const professional = await api.as(studio.professional.userId);

    await professional.get(`${path}/schedule`).expect(200);
    await professional.get(`${path}/time-off`).expect(200);
    await professional.get(`/professionals/${colleague.id}/schedule`).expect(403);
    await professional.get(`/professionals/${colleague.id}/time-off`).expect(403);
    await professional.put(`${path}/schedule`, { windows: [] }).expect(403);
    await professional.post(`${path}/time-off`, block('2027-04-26', '09:00', '10:00')).expect(403);
    await client.get(`${path}/schedule`).expect(403);
  });

  it("answers 404 for another tenant's professional or time off, and changes nothing", async () => {
    const other = await seedTenant(api.db);
    const otherPath = `/professionals/${other.professional.id}`;
    const otherAdmin = await api.as(other.adminId);
    const theirs = await otherAdmin.post(`${otherPath}/time-off`, block('2027-04-26', '09:00', '10:00')).expect(201);

    await admin.get(`${otherPath}/schedule`).expect(404);
    await admin.put(`${otherPath}/schedule`, { windows: [] }).expect(404);
    await admin.get(`${otherPath}/time-off`).expect(404);
    await admin.post(`${otherPath}/time-off`, block('2027-04-26', '10:00', '11:00')).expect(404);
    await admin.delete(`${otherPath}/time-off/${theirs.body.id}`).expect(404);
    await admin.delete(`${path}/time-off/${theirs.body.id}`).expect(404);

    const week = await api.db.select().from(schedules).where(eq(schedules.professionalId, other.professional.id));
    expect(week).toHaveLength(7);
    expect((await otherAdmin.get(`${otherPath}/time-off`).expect(200)).body).toHaveLength(1);
  });
});
