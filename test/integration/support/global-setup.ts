import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

// One disposable PostgreSQL for the whole run, migrated from empty like a new environment.
export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:17.12-alpine').start();
  const url = container.getConnectionUri();
  const db = drizzle(url);
  await migrate(db, { migrationsFolder: join(import.meta.dirname, '../../../drizzle') });
  await db.$client.end();
  project.provide('databaseUrl', url);
  return async () => {
    await container.stop();
  };
}
