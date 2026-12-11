import { customType, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** What every schema file builds on: the column helpers and the tenant every business row belongs to. */
export const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const tstzrange = customType<{ data: string; driverData: string }>({
  dataType: () => 'tstzrange',
});

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });
