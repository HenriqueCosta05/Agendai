import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { fromDrizzle, type PgBoss } from 'pg-boss';
import { outboxEvents } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { Clock } from '../../shared/time/clock.js';
import { OUTBOX_QUEUE } from './queues.js';

const BATCH = 100;

/** Moves due events to the queue. The one place that reads events of every tenant, and only their ids. */
@Injectable()
export class OutboxRelay {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly clock: Clock,
  ) {}

  // One transaction for the job and the mark: an event is queued exactly when it is recorded as queued.
  dispatchDue(boss: PgBoss): Promise<number> {
    return this.db.transaction(async (tx) => {
      const due = await this.claim(tx);
      for (const job of due) {
        await boss.send(OUTBOX_QUEUE, job, { db: fromDrizzle(tx, sql) });
      }
      if (due.length > 0) {
        const ids = due.map((job) => job.eventId);
        await tx.update(outboxEvents).set({ dispatchedAt: this.clock.now() }).where(inArray(outboxEvents.id, ids));
      }
      return due.length;
    });
  }

  private claim(tx: Transaction) {
    return tx
      .select({ eventId: outboxEvents.id, tenantId: outboxEvents.tenantId })
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.status, 'pending'),
          isNull(outboxEvents.dispatchedAt),
          lte(outboxEvents.dueAt, this.clock.now()),
          or(isNull(outboxEvents.claimedUntil), lte(outboxEvents.claimedUntil, this.clock.now())),
        ),
      )
      .orderBy(outboxEvents.dueAt)
      .limit(BATCH)
      .for('update', { skipLocked: true });
  }
}
