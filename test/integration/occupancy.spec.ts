import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, units } from '../../src/shared/database/schema.js';
import { startApi, type Api } from './support/api.js';
import { addProfessional, addTimeOff, seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let studio: Studio;
let quietUnit: string;

type Status = 'confirmed' | 'completed' | 'no_show' | 'late_cancel' | 'cancelled';

const pad = (hour: number) => String(hour).padStart(2, '0');

// 50 minutes and 10 of buffer, in Lisbon summer time (UTC+1).
const slot = (day: string, hour: number, status: Status) => ({
  tenantId: studio.tenantId,
  professionalId: studio.professional.id,
  serviceId: studio.serviceId,
  clientId: studio.clientId,
  period: `[${day}T${pad(hour)}:00:00+01:00,${day}T${pad(hour + 1)}:00:00+01:00)`,
  bufferMin: 10,
  status,
  idempotencyKey: randomUUID(),
});

// By hand: 09:00-12:00 on two days is 360 min, minus 60 of time off = 300. Kept: completed, no-show and
// confirmed = 180 min, so 0.6. One attended and two absences (no-show, late cancellation), so 2/3.
beforeAll(async () => {
  api = await startApi();
  studio = await seedTenant(api.db);
  await addTimeOff(api.db, studio, '2027-04-06T09:00:00+01:00', '2027-04-06T10:00:00+01:00');
  await api.db.insert(bookings).values([
    slot('2027-04-05', 9, 'completed'),
    slot('2027-04-05', 10, 'no_show'),
    slot('2027-04-05', 11, 'late_cancel'),
    slot('2027-04-06', 10, 'confirmed'),
    slot('2027-04-06', 11, 'cancelled'),
    // The day after the period: must not count.
    slot('2027-04-07', 9, 'no_show'),
  ]);
  const values = { tenantId: studio.tenantId, name: 'Z quiet', timezone: 'America/Sao_Paulo' };
  [{ id: quietUnit }] = await api.db.insert(units).values(values).returning({ id: units.id });
  await addProfessional(api.db, studio.tenantId, quietUnit);
});

afterAll(() => api.close());

const path = (query: string) => `/metrics/occupancy?from=2027-04-05&to=2027-04-06${query}`;

describe('RF-17 occupancy and absence rate', () => {
  it('matches the values computed by hand', async () => {
    const admin = await api.as(studio.adminId);

    const { body } = await admin.get(path(`&unitId=${studio.unitId}`)).expect(200);

    expect(body.units).toEqual([
      {
        unitId: studio.unitId,
        unitName: 'Unit',
        timeZone: 'Europe/Lisbon',
        availableMinutes: 300,
        occupiedMinutes: 180,
        occupancyRate: 0.6,
        attended: 1,
        absences: 2,
        noShowRate: 0.6667,
      },
    ]);
  });

  it('lists every unit of the tenant when none is named', async () => {
    const admin = await api.as(studio.adminId);

    const { body } = await admin.get(path('')).expect(200);

    expect(body.units.map((unit: { unitId: string }) => unit.unitId)).toEqual([studio.unitId, quietUnit]);
    expect(body.units[1]).toMatchObject({ availableMinutes: 360, occupancyRate: 0, noShowRate: null });
  });

  it.each(['clientId', 'otherClientId'] as const)('answers 403 to a client (%s)', async (who) => {
    const client = await api.as(studio[who]);

    await client.get(path('')).expect(403);
  });

  it('answers 403 to a professional', async () => {
    const professional = await api.as(studio.professional.userId);

    await professional.get(path('')).expect(403);
  });

  it("answers 404 for another tenant's unit, and counts nothing of it", async () => {
    const other = await seedTenant(api.db);
    const intruder = await api.as(other.adminId);

    await intruder.get(path(`&unitId=${studio.unitId}`)).expect(404);
    const { body } = await intruder.get(path('')).expect(200);
    expect(body.units).toMatchObject([{ unitId: other.unitId, occupiedMinutes: 0, absences: 0 }]);
  });

  it('refuses a range longer than 31 days', async () => {
    const admin = await api.as(studio.adminId);

    await admin.get('/metrics/occupancy?from=2027-04-01&to=2027-05-15').expect(400);
  });
});
