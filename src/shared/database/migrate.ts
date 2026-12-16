import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { join } from 'node:path';
import { PgBoss } from 'pg-boss';
import { DEAD_QUEUE, OUTBOX_QUEUE, OUTBOX_QUEUE_OPTIONS } from '../../features/outbox/queues.js';
import type { DatabaseRole } from './role-check.js';

export interface Login {
  url: string;
  role: DatabaseRole;
}

const installQueue = async (connectionString: string) => {
  const boss = new PgBoss({ connectionString, schedule: false, supervise: false, max: 2 });
  await boss.start();
  await boss.createQueue(DEAD_QUEUE);
  await boss.createQueue(OUTBOX_QUEUE, OUTBOX_QUEUE_OPTIONS);
  await boss.updateQueue(OUTBOX_QUEUE, OUTBOX_QUEUE_OPTIONS);
  await boss.stop({ graceful: false });
};

// Granted again on every run, since a new version of the queue library may add tables.
const grantQueue = async (db: NodePgDatabase) => {
  await db.execute(sql`GRANT USAGE ON SCHEMA pgboss TO agendai_worker`);
  await db.execute(sql`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO agendai_worker`);
  await db.execute(sql`GRANT USAGE ON ALL SEQUENCES IN SCHEMA pgboss TO agendai_worker`);
};

// DDL takes no parameters, so PostgreSQL itself quotes the name and the password.
const provisionLogin = async (db: NodePgDatabase, { url, role }: Login) => {
  const { username, password } = new URL(url);
  const name = decodeURIComponent(username);
  const secret = password ? decodeURIComponent(password) : null;
  const found = await db.execute<{ known: number }>(sql`SELECT 1 AS known FROM pg_roles WHERE rolname = ${name}`);
  const verb = found.rows.length > 0 ? 'ALTER' : 'CREATE';
  const { rows } = await db.execute<{ login: string; membership: string }>(sql`
    SELECT format('%s ROLE %I LOGIN PASSWORD %L', ${verb}::text, ${name}::text, ${secret}::text) AS login,
      format('GRANT %I TO %I', ${role}::text, ${name}::text) AS membership`);
  await db.execute(sql.raw(rows[0].login));
  await db.execute(sql.raw(rows[0].membership));
};

/** Applies the migrations and installs the queue, as the owner of the schema. */
export const migrateDatabase = async (ownerUrl: string, logins: Login[] = []) => {
  const db = drizzle(ownerUrl);
  try {
    await migrate(db, { migrationsFolder: join(import.meta.dirname, '../../../drizzle') });
    await installQueue(ownerUrl);
    await grantQueue(db);
    for (const login of logins) {
      await provisionLogin(db, login);
    }
  } finally {
    await db.$client.end();
  }
};
