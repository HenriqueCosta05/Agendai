import { count, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, schedules, services } from '../../src/shared/database/schema.js';
import { startApi, type Api, type Caller } from './support/api.js';
import { addProfessional, seedTenant, type Studio } from './support/fixtures.js';

const BOOKINGS = 10_000;
const SAMPLES = 100;

let api: Api;
let studio: Studio;
let admin: Caller;

// 20 professionals working 9h-18h in one unit, with three services.
const seedBusyUnit = async () => {
  studio = await seedTenant(api.db);
  const { tenantId, unitId } = studio;
  for (let extra = 0; extra < 19; extra += 1) {
    await addProfessional(api.db, tenantId, unitId);
  }
  await api.db.update(schedules).set({ endTime: '18:00' }).where(eq(schedules.tenantId, tenantId));
  await api.db.insert(services).values([
    { tenantId, name: 'Consultation', durationMin: 30, bufferMin: 0 },
    { tenantId, name: 'Therapy', durationMin: 80, bufferMin: 10 },
  ]);
};

// Every other hour of each professional's day is booked, from the week after NOW, until there are 10,000.
const seedBookings = () =>
  api.db.execute(sql`
    INSERT INTO bookings (tenant_id, professional_id, client_id, service_id, period, buffer_min, status, idempotency_key)
    SELECT ${studio.tenantId}, p.id, ${studio.clientId}, ${studio.serviceId},
           tstzrange(slot, slot + interval '60 minutes'), 10, 'confirmed', gen_random_uuid()::text
    FROM professionals p
    CROSS JOIN generate_series(0, 120) AS day
    CROSS JOIN generate_series(0, 8, 2) AS hour
    CROSS JOIN LATERAL (
      SELECT (timestamp '2027-03-29 09:00' + make_interval(days => day, hours => hour)) AT TIME ZONE 'Europe/Lisbon' AS slot
    ) AS slots
    WHERE p.tenant_id = ${studio.tenantId}
    ORDER BY day, hour
    LIMIT ${BOOKINGS}
  `);

beforeAll(async () => {
  api = await startApi();
  await seedBusyUnit();
  await seedBookings();
  await api.db.execute(sql`ANALYZE`);
  admin = await api.as(studio.adminId);
});

afterAll(() => api.close());

const percentile = (sorted: number[], share: number) => sorted[Math.ceil(sorted.length * share) - 1];

const measure = async (path: string) => {
  const times: number[] = [];
  for (let sample = 0; sample < SAMPLES; sample += 1) {
    const started = performance.now();
    await admin.get(path).expect(200);
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  return { p50: percentile(times, 0.5), p95: percentile(times, 0.95) };
};

describe('RNF-01 availability latency with 10,000 bookings', () => {
  it('has the 10,000 bookings', async () => {
    const [{ total }] = await api.db
      .select({ total: count() })
      .from(bookings)
      .where(eq(bookings.tenantId, studio.tenantId));
    expect(total).toBe(BOOKINGS);
  });

  it.each([
    ['7 days', '2027-04-04'],
    ['31 days, the largest range', '2027-04-28'],
  ])('keeps p95 under 200 ms over %s', async (label, to) => {
    const { p50, p95 } = await measure(`/units/${studio.unitId}/availability?from=2027-03-29&to=${to}`);

    process.stdout.write(`RNF-01 ${label}: p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms (n=${SAMPLES})\n`);
    expect(p95).toBeLessThan(200);
  });
});
