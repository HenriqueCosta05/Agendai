import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { runInScope } from '../../src/shared/database/db-scope.js';
import { assertRestrictedRole } from '../../src/shared/database/role-check.js';
import { bookings, units, users } from '../../src/shared/database/schema.js';
import { ScopedPool } from '../../src/shared/database/scoped-pool.js';
import { bookingFor, seedTenant, type Studio } from './support/fixtures.js';
import { emailOf, startOutbox } from './support/outbox.js';

const TENANT_TABLES = [
  'tenants',
  'users',
  'units',
  'services',
  'professionals',
  'schedules',
  'time_off',
  'class_sessions',
  'professional_occupancy',
  'bookings',
  'waitlist_entries',
  'outbox_events',
  'payment_events',
];

let outbox: Awaited<ReturnType<typeof startOutbox>>;
let first: Studio;
let second: Studio;
const pools: pg.Pool[] = [];

const connect = (connectionString: string) => {
  const pool = new pg.Pool({ connectionString, max: 1 });
  pools.push(pool);
  return pool;
};

const scopedDatabase = (max: number) => {
  const client = new ScopedPool({ connectionString: inject('databaseUrl'), max });
  pools.push(client);
  return drizzle({ client });
};

const count = async (pool: pg.Pool, table: string) => {
  const { rows } = await pool.query<{ total: string }>('SELECT count(*) AS total FROM ' + pg.escapeIdentifier(table));
  return Number(rows[0].total);
};

beforeAll(async () => {
  outbox = await startOutbox();
  first = await seedTenant(outbox.api.db);
  second = await seedTenant(outbox.api.db);
  for (const studio of [first, second]) {
    const client = await outbox.api.as(studio.clientId);
    await client.book(bookingFor(studio, '2027-04-02T09:00:00+01:00')).expect(201);
  }
});

afterAll(async () => {
  await Promise.all(pools.map((pool) => pool.end()));
  await outbox.api.close();
});

beforeEach(() => {
  outbox.channel.sent = [];
});

describe('RNF-14 row level security', () => {
  it('is enabled and forced on every table that holds a tenant', async () => {
    const { rows } = await outbox.api.db.execute<{ name: string; protected: boolean }>(sql`
      SELECT c.relname AS name, c.relrowsecurity AND c.relforcerowsecurity AS protected FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND (c.relname = 'tenants'
        OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id'))`);

    expect(rows.map((row) => row.name).sort()).toEqual([...TENANT_TABLES].sort());
    expect(rows.filter((row) => !row.protected)).toEqual([]);
  });

  it.each(['databaseUrl', 'ownerDatabaseUrl'] as const)('returns no row to %s with no tenant set', async (login) => {
    const pool = connect(inject(login));

    for (const table of TENANT_TABLES) {
      expect({ table, rows: await count(pool, table) }).toEqual({ table, rows: 0 });
    }
  });

  it('keeps nothing on the connection after the transaction that set the tenant', async () => {
    const db = scopedDatabase(1);
    const scope = { tenantId: first.tenantId };

    const alone = await runInScope(scope, () => db.select().from(units));
    const inside = await runInScope(scope, () => db.transaction((tx) => tx.select().from(units)));

    expect(alone.map((unit) => unit.id)).toEqual([first.unitId]);
    expect(inside.map((unit) => unit.id)).toEqual([first.unitId]);
    expect(await db.select().from(units)).toEqual([]);
  });

  it('keeps tenants apart when concurrent work shares a small pool', async () => {
    const db = scopedDatabase(2);
    const studios = Array.from({ length: 20 }, (_, index) => (index % 2 ? first : second));

    const seen = await Promise.all(
      studios.map(({ tenantId }) => runInScope({ tenantId }, () => db.select().from(bookings))),
    );

    expect(seen.map((rows) => rows.map((row) => row.tenantId))).toEqual(studios.map(({ tenantId }) => [tenantId]));
  });

  it("refuses to write into another tenant, and does not see that tenant's rows to change them", async () => {
    const db = scopedDatabase(1);
    const scope = { tenantId: first.tenantId };

    const intruder = runInScope(scope, () =>
      db.insert(units).values({ tenantId: second.tenantId, name: 'Intruder', timezone: 'UTC' }),
    );
    await expect(intruder).rejects.toMatchObject({ cause: { code: '42501' } });
    const changed = await runInScope(scope, () =>
      db.update(units).set({ name: 'Taken' }).where(eq(units.id, second.unitId)).returning(),
    );
    expect(changed).toEqual([]);
  });

  it('accepts only the restricted login that each process is meant to use', async () => {
    const api = connect(inject('databaseUrl'));
    const worker = connect(inject('workerDatabaseUrl'));
    const owner = connect(inject('ownerDatabaseUrl'));
    const admin = connect(inject('adminDatabaseUrl'));

    await expect(assertRestrictedRole(api, 'agendai_api')).resolves.toBeUndefined();
    await expect(assertRestrictedRole(worker, 'agendai_worker')).resolves.toBeUndefined();
    await expect(assertRestrictedRole(api, 'agendai_worker')).rejects.toThrow('not a member of agendai_worker');
    await expect(assertRestrictedRole(owner, 'agendai_api')).rejects.toThrow('owns tables');
    await expect(assertRestrictedRole(admin, 'agendai_api')).rejects.toThrow('superuser');
  });
});

describe('RNF-14 requests that arrive before the tenant is known', () => {
  const http = () => request(outbox.api.app.getHttpServer());
  const email = `${randomUUID()}@example.test`;
  const password = 'a long enough password';

  it('signs up, signs in, refreshes and reads the caller', async () => {
    await http().post('/auth/sign-up').send({ tenantName: 'New', name: 'Owner', email, password }).expect(201);
    const signedIn = await http().post('/auth/token').send({ email, password }).expect(200);
    const refreshed = await http()
      .post('/auth/token/refresh')
      .send({ refreshToken: signedIn.body.refreshToken })
      .expect(200);

    const me = await http().get('/me').set('Authorization', `Bearer ${refreshed.body.accessToken}`).expect(200);
    expect(me.body).toMatchObject({ email, role: 'admin' });
    await http().post('/auth/sign-up').send({ tenantName: 'Again', name: 'Owner', email, password }).expect(409);
  });

  it('refuses a member whose e-mail belongs to another tenant, without showing that row', async () => {
    const admin = await outbox.api.as(first.adminId);
    const taken = await emailOf(outbox.api, second.clientId);

    await admin.post('/members', { name: 'Copy', email: taken, password, role: 'client' }).expect(409);

    const rows = await outbox.api.db.select().from(users).where(eq(users.email, taken));
    expect(rows.map((row) => row.tenantId)).toEqual([second.tenantId]);
  });
});

describe('RNF-31 the worker role', () => {
  it('reads events of every tenant but no booking without a tenant', async () => {
    const pool = connect(inject('workerDatabaseUrl'));

    expect(await count(pool, 'outbox_events')).toBeGreaterThanOrEqual(2);
    expect(await count(pool, 'bookings')).toBe(0);
    expect(await count(pool, 'waitlist_entries')).toBe(0);
  });

  it('has no right to read passwords or tokens, or to delete bookings', async () => {
    const pool = connect(inject('workerDatabaseUrl'));
    const denied = { code: '42501' };

    await expect(pool.query('SELECT password_hash FROM users')).rejects.toMatchObject(denied);
    await expect(pool.query('SELECT * FROM refresh_tokens')).rejects.toMatchObject(denied);
    await expect(pool.query('SELECT * FROM idempotency_keys')).rejects.toMatchObject(denied);
    await expect(pool.query('DELETE FROM bookings')).rejects.toMatchObject(denied);
  });

  it('delivers the due events of two tenants', async () => {
    outbox.api.clock.set('2027-04-01T09:00:00+01:00');

    await outbox.worker.runOnce();

    for (const studio of [first, second]) {
      expect(outbox.channel.to(await emailOf(outbox.api, studio.clientId))).toHaveLength(1);
    }
  });
});
