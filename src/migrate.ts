import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { migrateDatabase, type Login } from './shared/database/migrate.js';

// A job of its own, not the application: it needs the owner of the schema and none of the API's variables.
@Module({ imports: [ConfigModule.forRoot()] })
class MigrationModule {}

const context = await NestFactory.createApplicationContext(MigrationModule, { logger: ['error', 'warn'] });
const config = context.get<ConfigService<Record<string, string>>>(ConfigService);

const required = (name: string): string => {
  const value = config.get(name);
  if (!value) {
    throw new Error(`Set ${name}`);
  }
  return value;
};

// For local stacks. In production the logins are created once by hand, as docs/runbook.md describes.
const logins = (): Login[] => {
  if (config.get('PROVISION_DB_LOGINS') !== 'true') {
    return [];
  }
  return [
    { url: required('DATABASE_URL'), role: 'agendai_api' },
    { url: required('WORKER_DATABASE_URL'), role: 'agendai_worker' },
  ];
};

await migrateDatabase(config.get('MIGRATION_DATABASE_URL') || required('DATABASE_URL'), logins());
await context.close();
