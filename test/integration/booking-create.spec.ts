import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings } from '../../src/shared/database/schema.js';
import { startApi, type Api, type Caller } from './support/api.js';
import { addTimeOff, bookingFor, seedTenant, type Studio } from './support/fixtures.js';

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

const at = (date: string, hour: string) => bookingFor(studio, `${date}T${hour}:00+01:00`);

describe('RF-03 only offered times', () => {
  it('answers 422 OUTSIDE_SCHEDULE off the grid and during time off', async () => {
    await addTimeOff(api.db, studio, '2027-04-02T00:00:00+01:00', '2027-04-03T00:00:00+01:00');

    for (const body of [at('2027-04-01', '09:30'), at('2027-04-01', '14:00'), at('2027-04-02', '09:00')]) {
      const response = await client.book(body).expect(422);
      expect(response.body.code).toBe('OUTSIDE_SCHEDULE');
    }
  });
});

describe('RF-04 conflicts', () => {
  it('gives one 201 and 49 409 SLOT_TAKEN to 50 simultaneous requests', async () => {
    const body = at('2027-04-05', '09:00');

    const responses = await Promise.all(Array.from({ length: 50 }, () => client.book(body)));

    expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
    expect(responses.filter((response) => response.body.code === 'SLOT_TAKEN')).toHaveLength(49);
    const stored = await api.db
      .select()
      .from(bookings)
      .where(and(eq(bookings.tenantId, studio.tenantId), eq(bookings.professionalId, studio.professional.id)));
    expect(stored).toHaveLength(1);
  });
});

describe('RF-07 who books for whom', () => {
  it('forbids a client from booking for someone else', async () => {
    const body = { ...at('2027-04-06', '09:00'), clientId: studio.otherClientId };

    expect((await client.book(body).expect(403)).body.code).toBe('FORBIDDEN');
  });

  it('lets an admin book for a client of the tenant, and requires naming one', async () => {
    const body = at('2027-04-06', '10:00');

    expect((await admin.book(body).expect(400)).body.code).toBe('CLIENT_ID_REQUIRED');
    const created = await admin.book({ ...body, clientId: studio.otherClientId }).expect(201);
    expect(created.body.clientId).toBe(studio.otherClientId);
  });

  it("accepts the client's own id in upper case", async () => {
    const body = { ...at('2027-04-08', '09:00'), clientId: studio.clientId.toUpperCase() };

    await client.book(body).expect(201);
  });

  it('does not let a professional create a booking', async () => {
    const professional = await api.as(studio.professional.userId);

    await professional.book(at('2027-04-06', '11:00')).expect(403);
  });
});

describe('RF-08 booking window', () => {
  it('answers 422 OUTSIDE_BOOKING_WINDOW for the past and beyond 60 days', async () => {
    for (const body of [at('2027-03-21', '09:00'), at('2027-05-22', '09:00')]) {
      const response = await client.book(body).expect(422);
      expect(response.body.code).toBe('OUTSIDE_BOOKING_WINDOW');
    }
  });
});

describe('RNF-04 creation isolation', () => {
  it("answers 404 for another tenant's professional, service or client", async () => {
    const other = await seedTenant(api.db);
    const body = at('2027-04-07', '09:00');

    await client.book({ ...body, professionalId: other.professional.id }).expect(404);
    await client.book({ ...body, serviceId: other.serviceId }).expect(404);
    await admin.book({ ...body, clientId: other.clientId }).expect(404);
  });
});

const expectProblem = (response: request.Response, status: number, code: string) => {
  expect(response.status).toBe(status);
  expect(response.headers['content-type']).toContain('application/problem+json');
  expect(response.body).toMatchObject({ status, code });
  expect(response.body.type).toEqual(expect.any(String));
  expect(response.body.title).toEqual(expect.any(String));
};

describe('RNF-02 problem details', () => {
  it('covers validation, malformed JSON and a missing token', async () => {
    expectProblem(await client.book({ startsAt: '2027-04-07T09:00:00' }), 400, 'VALIDATION_FAILED');
    const server = api.app.getHttpServer();
    const broken = await request(server).post('/bookings').set('Content-Type', 'application/json').send('{');
    expectProblem(broken, 400, 'BAD_REQUEST');
    const anonymous = await request(server).get('/bookings');
    expectProblem(anonymous, 401, 'MISSING_CREDENTIALS');
    const forged = await request(server).get('/bookings').set('Authorization', 'Bearer x.y.z');
    expectProblem(forged, 401, 'UNAUTHORIZED');
    expect(anonymous.headers['www-authenticate']).toContain('Bearer');
  });

  it('covers a bad id and an unknown booking', async () => {
    expectProblem(await client.get('/bookings/nope'), 400, 'BAD_REQUEST');
    expectProblem(await client.get(`/bookings/${studio.tenantId}`), 404, 'NOT_FOUND');
  });
});
