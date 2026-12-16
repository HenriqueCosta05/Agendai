import { sql } from 'drizzle-orm';
import { boolean, index, integer, json, jsonb, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { at, tenantId } from './columns.js';

// processed: delivered. cancelled: superseded or no longer wanted, never delivered. failed: dead-lettered.
export const outboxStatus = pgEnum('outbox_status', ['pending', 'processed', 'failed', 'cancelled']);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: outboxStatus('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    /** The booking or waitlist entry the event is about, to cancel what it supersedes. */
    aggregateId: uuid('aggregate_id').notNull(),
    /** When the event may be delivered, on the application clock. */
    dueAt: at('due_at').notNull(),
    dispatchedAt: at('dispatched_at'),
    /** While a delivery is sending, with no lock held: no other delivery of this event starts before it. */
    claimedUntil: at('claimed_until'),
    processedAt: at('processed_at'),
    lastError: text('last_error'),
    /** The trace of the request that wrote the event, so its delivery appears in the same one. */
    traceParent: text('trace_parent'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('outbox_events_status_idx').on(table.status, table.createdAt),
    index('outbox_events_due_idx')
      .on(table.dueAt)
      .where(sql`${table.status} = 'pending' AND ${table.dispatchedAt} IS NULL`),
    index('outbox_events_aggregate_idx').on(table.tenantId, table.aggregateId),
    index('outbox_events_sent_idx').on(table.tenantId, table.processedAt),
  ],
);

// Records of @nestjs/idempotency. `key` is a digest of tenant, user and client key, so there is no tenant_id.
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    key: text('key').primaryKey(),
    fingerprint: text('fingerprint').notNull(),
    owner: text('owner'),
    // json, not jsonb: a stored response may contain U+0000, which jsonb refuses.
    response: json('response').$type<Record<string, unknown>>(),
    expiresAt: at('expires_at').notNull(),
  },
  (table) => [index('idempotency_keys_expires_at_idx').on(table.expiresAt)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: text('id').primaryKey(),
    familyId: text('family_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    familyExpiresAt: at('family_expires_at').notNull(),
    usedAt: at('used_at'),
    revoked: boolean('revoked').notNull().default(false),
    claims: jsonb('claims').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('refresh_tokens_family_id_idx').on(table.familyId),
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_family_expires_at_idx').on(table.familyExpiresAt),
  ],
);
