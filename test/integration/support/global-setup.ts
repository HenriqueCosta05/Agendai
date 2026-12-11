import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { TestProject } from 'vitest/node';
import { migrateDatabase } from '../../../src/shared/database/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The login the API runs with: row level security applies to it. */
    databaseUrl: string;
    workerDatabaseUrl: string;
    ownerDatabaseUrl: string;
    /** A superuser, for fixtures and for looking at what the application wrote. */
    adminDatabaseUrl: string;
  }
}

const loginUrl = (adminUrl: string, username: string) => {
  const url = new URL(adminUrl);
  url.username = username;
  url.password = randomBytes(12).toString('hex');
  return url.toString();
};

// The schema belongs to a login that is not a superuser, as on a managed PostgreSQL.
const createOwner = async (adminUrl: string) => {
  const owner = loginUrl(adminUrl, 'schema_owner');
  const { password, pathname } = new URL(owner);
  const db = drizzle(adminUrl);
  const { rows } = await db.execute<{ create: string; own: string }>(sql`
    SELECT format('CREATE ROLE schema_owner LOGIN CREATEROLE PASSWORD %L', ${password}::text) AS create,
      format('ALTER DATABASE %I OWNER TO schema_owner', ${pathname.slice(1)}::text) AS own`);
  await db.execute(sql.raw(rows[0].create));
  await db.execute(sql.raw(rows[0].own));
  await db.$client.end();
  return owner;
};

// One disposable PostgreSQL for the whole run, migrated from empty like a new environment.
export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:17.12-alpine').start();
  const admin = container.getConnectionUri();
  const api = loginUrl(admin, 'api_login');
  const worker = loginUrl(admin, 'worker_login');
  const owner = await createOwner(admin);
  await migrateDatabase(owner, [
    { url: api, role: 'agendai_api' },
    { url: worker, role: 'agendai_worker' },
  ]);
  project.provide('ownerDatabaseUrl', owner);
  project.provide('databaseUrl', api);
  project.provide('workerDatabaseUrl', worker);
  project.provide('adminDatabaseUrl', admin);
  return async () => {
    await container.stop();
  };
}
