import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { fromDrizzle, type PgBoss } from 'pg-boss';
import { WORKER_DB } from '../../shared/database/connections.js';
import { outboxEvents } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { OFFER_EXPIRES } from '../../shared/outbox/waitlist-events.js';
import { Clock } from '../../shared/time/clock.js';
import { ErrorReporter } from '../../shared/errors/error-reporter.js';
import { OUTBOX_QUEUE, type DeliveryJob } from './queues.js';

const BATCH = 100;
// What one tenant may take of a batch, so a backlog of its own never fills a pass.
const PER_TENANT = 20;

// Each tenant's events numbered in the order it wants them: offer expiry first, as a seat waits on it.
const turn = sql<number>`row_number() OVER (
  PARTITION BY ${outboxEvents.tenantId}
  ORDER BY (${outboxEvents.type} = ${OFFER_EXPIRES}) DESC, ${outboxEvents.dueAt}
)`.as('turn');

// Everyone's first event before anyone's second.
const nextInTurn = (tx: Transaction, due: SQL | undefined) => {
  const ranked = tx
    .select({ id: outboxEvents.id, dueAt: outboxEvents.dueAt, turn })
    .from(outboxEvents)
    .where(due)
    .as('ranked');
  return tx
    .select({ id: ranked.id })
    .from(ranked)
    .where(lte(ranked.turn, PER_TENANT))
    .orderBy(ranked.turn, ranked.dueAt)
    .limit(BATCH);
};

/** Moves due events to the queue. The one place that reads events of every tenant, and no payloads. */
@Injectable()
export class OutboxRelay {
  constructor(
    @InjectDrizzle(WORKER_DB) private readonly db: NodePgDatabase,
    private readonly clock: Clock,
    private readonly reporter: ErrorReporter,
  ) {}

  /** The queue gave up on the event: it stays here as failed, to be looked at and sent back by hand. */
  async deadLetter({ tenantId, eventId }: DeliveryJob) {
    const event = and(eq(outboxEvents.tenantId, tenantId), eq(outboxEvents.id, eventId));
    await this.db
      .update(outboxEvents)
      .set({ status: 'failed' })
      .where(and(event, eq(outboxEvents.status, 'pending')));
    const gaveUp = new Error('An outbox event was dead-lettered after its last attempt');
    this.reporter.report(gaveUp, { event_id: eventId, tenant_id: tenantId });
  }

  // One transaction for the job and the mark: an event is queued exactly when it is recorded as queued.
  dispatchDue(boss: PgBoss): Promise<number> {
    return this.db.transaction(async (tx) => {
      const due = await this.claim(tx);
      for (const { type, ...job } of due) {
        const priority = type === OFFER_EXPIRES ? 1 : 0;
        await boss.send(OUTBOX_QUEUE, job, { priority, db: fromDrizzle(tx, sql) });
      }
      if (due.length > 0) {
        const ids = due.map((job) => job.eventId);
        await tx.update(outboxEvents).set({ dispatchedAt: this.clock.now() }).where(inArray(outboxEvents.id, ids));
      }
      return due.length;
    });
  }

  private claim(tx: Transaction) {
    const due = and(
      eq(outboxEvents.status, 'pending'),
      isNull(outboxEvents.dispatchedAt),
      lte(outboxEvents.dueAt, this.clock.now()),
      or(isNull(outboxEvents.claimedUntil), lte(outboxEvents.claimedUntil, this.clock.now())),
    );
    // The conditions again beside the lock: another instance may have queued a row in the meantime.
    return tx
      .select({
        eventId: outboxEvents.id,
        tenantId: outboxEvents.tenantId,
        type: outboxEvents.type,
        traceParent: outboxEvents.traceParent,
      })
      .from(outboxEvents)
      .where(and(inArray(outboxEvents.id, nextInTurn(tx, due)), due))
      .for('update', { skipLocked: true });
  }
}
