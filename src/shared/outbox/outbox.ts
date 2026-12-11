import { and, eq } from 'drizzle-orm';
import { outboxEvents } from '../database/schema.js';
import type { Transaction } from '../database/transaction.js';
import { currentTraceParent } from '../tracing/trace-context.js';

export interface NewEvent {
  tenantId: string;
  type: string;
  aggregateId: string;
  /** Ids and instants only: a handler reads everything else again when it runs. */
  payload: Record<string, string>;
  dueAt: Date;
}

export type OutboxEvent = typeof outboxEvents.$inferSelect;

/** Writes events in the caller's transaction, so they exist exactly when the change they announce does. */
export const addEvents = async (tx: Transaction, events: NewEvent[]) => {
  if (events.length > 0) {
    const traceParent = currentTraceParent();
    await tx.insert(outboxEvents).values(events.map((event) => ({ ...event, traceParent })));
  }
};

export const cancelEvents = (tx: Transaction, tenantId: string, aggregateId: string) =>
  tx
    .update(outboxEvents)
    .set({ status: 'cancelled' })
    .where(
      and(
        eq(outboxEvents.tenantId, tenantId),
        eq(outboxEvents.aggregateId, aggregateId),
        eq(outboxEvents.status, 'pending'),
      ),
    );
