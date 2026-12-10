import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Api, type Caller } from './support/api.js';
import { addTimeOff, bookingFor, seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let lisbon: Studio;
let admin: Caller;

beforeAll(async () => {
  api = await startApi();
  lisbon = await seedTenant(api.db);
  admin = await api.as(lisbon.adminId);
});

afterAll(() => api.close());

const startsOn = async (caller: Caller, studio: Studio, date: string) => {
  const path = `/units/${studio.unitId}/availability?from=${date}&to=${date}`;
  const response = await caller.get(path).expect(200);
  return (response.body[0].slots as { startsAt: string }[]).map((slot) => slot.startsAt);
};

describe('RF-01 free times', () => {
  it('offers 9h, 10h and 11h for a 50 + 10 minute service on a 9h-12h schedule', async () => {
    expect(await startsOn(admin, lisbon, '2027-03-29')).toEqual([
      '2027-03-29T09:00:00+01:00',
      '2027-03-29T10:00:00+01:00',
      '2027-03-29T11:00:00+01:00',
    ]);
  });

  it('leaves out time off and confirmed bookings, and filters by service', async () => {
    await addTimeOff(api.db, lisbon, '2027-03-30T09:00:00+01:00', '2027-03-30T09:30:00+01:00');
    const client = await api.as(lisbon.clientId);
    await client.book(bookingFor(lisbon, '2027-03-30T10:00:00+01:00')).expect(201);

    expect(await startsOn(admin, lisbon, '2027-03-30')).toEqual(['2027-03-30T11:00:00+01:00']);
    const path = `/units/${lisbon.unitId}/availability?from=2027-03-30&to=2027-03-30&serviceId=${lisbon.serviceId}`;
    expect((await admin.get(path).expect(200)).body).toHaveLength(1);
  });

  it('hides what is outside the booking window', async () => {
    expect(await startsOn(admin, lisbon, '2027-05-30')).toEqual([]);
  });
});

describe('dates at the edge of the calendar', () => {
  it('answers 400 instead of looping or failing', async () => {
    for (const date of ['0000-01-01', '9999-12-31']) {
      await admin.get(`/units/${lisbon.unitId}/availability?from=${date}&to=${date}`).expect(400);
    }
    const client = await api.as(lisbon.clientId);
    for (const startsAt of ['0000-01-01T00:00:00Z', '9999-12-31T23:59:59-12:00']) {
      await client.book(bookingFor(lisbon, startsAt)).expect(400);
    }
  });
});

describe('RF-02 offsets', () => {
  it('keeps 9h local across the Lisbon change on 2027-03-28', async () => {
    expect((await startsOn(admin, lisbon, '2027-03-27'))[0]).toBe('2027-03-27T09:00:00+00:00');
    expect((await startsOn(admin, lisbon, '2027-03-28'))[0]).toBe('2027-03-28T09:00:00+01:00');
  });

  it('books 9h on the day of the change', async () => {
    const client = await api.as(lisbon.clientId);

    const response = await client.book(bookingFor(lisbon, '2027-03-28T08:00:00Z')).expect(201);

    expect(response.body.startsAt).toBe('2027-03-28T09:00:00+01:00');
    expect(response.body.endsAt).toBe('2027-03-28T09:50:00+01:00');
  });

  it('writes São Paulo times with its own offset', async () => {
    const studio = await seedTenant(api.db, 'America/Sao_Paulo');
    const caller = await api.as(studio.adminId);

    expect((await startsOn(caller, studio, '2027-03-29'))[0]).toBe('2027-03-29T09:00:00-03:00');
  });
});

describe('RNF-04 availability isolation', () => {
  it("answers 404 for another tenant's unit or service", async () => {
    const other = await seedTenant(api.db);
    const range = 'from=2027-03-29&to=2027-03-29';

    await admin.get(`/units/${other.unitId}/availability?${range}`).expect(404);
    await admin.get(`/units/${lisbon.unitId}/availability?${range}&serviceId=${other.serviceId}`).expect(404);
    await admin.get(`/units/${randomUUID()}/availability?${range}`).expect(404);
  });
});
