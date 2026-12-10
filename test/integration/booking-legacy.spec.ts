import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings } from '../../src/shared/database/schema.js';
import { startApi, type Api } from './support/api.js';
import { seedTenant, type Studio } from './support/fixtures.js';

let api: Api;
let studio: Studio;

beforeAll(async () => {
  api = await startApi();
  studio = await seedTenant(api.db);
});

afterAll(() => api.close());

const row = (hour: string, status: 'confirmed' | 'cancelled' = 'confirmed') => ({
  tenantId: studio.tenantId,
  professionalId: studio.professional.id,
  clientId: studio.clientId,
  period: `[2027-05-04T${hour}:00Z,2027-05-04T${hour}:30Z)`,
  status,
  idempotencyKey: randomUUID(),
});

// A row from before services were recorded can only be made with the trigger off.
const addOldRow = (hour: string) =>
  api.db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE bookings DISABLE TRIGGER bookings_service_required`);
    const [{ id }] = await tx.insert(bookings).values(row(hour)).returning({ id: bookings.id });
    await tx.execute(sql`ALTER TABLE bookings ENABLE TRIGGER bookings_service_required`);
    return id;
  });

const refusal = (write: PromiseLike<unknown>) =>
  Promise.resolve(write).then(
    () => 'accepted',
    (error: { cause?: { constraint?: string } }) => error.cause?.constraint,
  );

describe('bookings without a service', () => {
  it('cannot be created, not even as cancelled', async () => {
    for (const status of ['confirmed', 'cancelled'] as const) {
      expect(await refusal(api.db.insert(bookings).values(row('09', status)))).toBe('bookings_service_required');
    }
  });

  it('can be cancelled when they predate the column, and nothing else', async () => {
    const id = await addOldRow('10');
    const change = (values: Partial<typeof bookings.$inferInsert>) =>
      api.db.update(bookings).set(values).where(eq(bookings.id, id));

    expect(await refusal(change({ status: 'completed' }))).toBe('bookings_service_required');
    expect(await refusal(change({ period: '[2027-05-04T11:00Z,2027-05-04T11:30Z)' }))).toBe('bookings_service_required');
    expect(await refusal(change({ status: 'cancelled' }))).toBe('accepted');
  });

  it('cannot lose a service they have, even while being cancelled', async () => {
    const values = { ...row('12'), serviceId: studio.serviceId };
    const [{ id }] = await api.db.insert(bookings).values(values).returning({ id: bookings.id });
    const strip = api.db.update(bookings).set({ serviceId: null, status: 'cancelled' }).where(eq(bookings.id, id));

    expect(await refusal(strip)).toBe('bookings_service_required');
  });
});
