import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, services } from '../../src/shared/database/schema.js';
import { isExclusionViolation } from '../../src/shared/database/pg-errors.js';
import { startApi, type Api, type Caller } from './support/api.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let studio: Studio;
let client: Caller;

beforeAll(async () => {
  api = await startApi();
  studio = await seedTenant(api.db);
  client = await api.as(studio.clientId);
});

afterAll(() => api.close());

type Status = 'pending' | 'confirmed' | 'cancelled';

// Written straight to the table, so only the database can refuse it.
const insert = (from: string, to: string, status: Status = 'confirmed') =>
  api.db.insert(bookings).values({
    tenantId: studio.tenantId,
    professionalId: studio.professional.id,
    serviceId: studio.serviceId,
    clientId: studio.clientId,
    period: `[2027-05-03T${from}Z,2027-05-03T${to}Z)`,
    status,
    idempotencyKey: randomUUID(),
  });

const refused = async (from: string, to: string, status?: Status) => {
  const error = await insert(from, to, status).then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  return isExclusionViolation(error);
};

describe('RF-04 the database refuses overlaps on its own', () => {
  it('rejects any overlap and accepts periods that only touch', async () => {
    await insert('09:00', '10:00');

    expect(await refused('09:59', '11:00')).toBe(true);
    expect(await refused('08:00', '09:01')).toBe(true);
    expect(await refused('09:15', '09:30', 'pending')).toBe(true);
    await insert('10:00', '11:00');
    await insert('08:00', '09:00');
  });

  it('lets a cancelled booking free its time', async () => {
    await insert('13:00', '14:00', 'cancelled');

    expect(await refused('13:00', '14:00')).toBe(false);
  });

  it('indexes bookings by tenant and period', async () => {
    const found = await api.db.execute(sql`SELECT indexdef FROM pg_indexes WHERE indexname = 'bookings_tenant_period_idx'`);

    expect(String(found.rows[0]?.indexdef)).toContain('gist (tenant_id, period)');
  });
});

const statuses = (responses: { status: number }[]) => responses.map((response) => response.status).sort();

const at = (date: string, hour: string) => `${date}T${hour}:00+01:00`;

describe('RF-04 and RF-06 races between different writes', () => {
  it('gives a free time to one of a reschedule and many creations', async () => {
    const moving = await client.book(bookingFor(studio, at('2027-04-05', '09:00'))).expect(201);
    const target = at('2027-04-05', '10:00');
    const creations = Array.from({ length: 10 }, () => client.book(bookingFor(studio, target)));

    const reschedule = client.patch(`/bookings/${moving.body.id}/reschedule`, { startsAt: target });
    const responses = await Promise.all([reschedule, ...creations]);

    expect(responses.filter((response) => response.status < 300)).toHaveLength(1);
    expect(responses.filter((response) => response.body.code === 'SLOT_TAKEN')).toHaveLength(10);
  });

  it('refuses a partial overlap between services of different lengths', async () => {
    const [long] = await api.db
      .insert(services)
      .values({ tenantId: studio.tenantId, name: 'Long', durationMin: 80, bufferMin: 10 })
      .returning();
    const first = client.book(bookingFor(studio, at('2027-04-06', '10:00')));
    const second = client.book({ ...bookingFor(studio, at('2027-04-06', '09:00')), serviceId: long.id });

    expect(statuses(await Promise.all([first, second]))).toEqual([201, 409]);
  });
});
