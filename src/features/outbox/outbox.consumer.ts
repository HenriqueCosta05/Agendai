import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Span } from '@opentelemetry/api';
import { and, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { outboxEvents } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { OutboxHandlers, type Outcome } from '../../shared/outbox/outbox.handlers.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import { describeFailure } from './failure.js';
import { OutboxMetrics } from './outbox.metrics.js';
import type { DeliveryJob } from './queues.js';

const pendingEvent = ({ tenantId, eventId }: DeliveryJob) =>
  and(eq(outboxEvents.tenantId, tenantId), eq(outboxEvents.id, eventId), eq(outboxEvents.status, 'pending'));

const attempted = sql`${outboxEvents.attempts} + 1`;

/** Delivers one event. The event row is the record that deduplicates by event id: only a pending one runs. */
@Injectable()
export class OutboxConsumer {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly handlers: OutboxHandlers,
    private readonly clock: Clock,
    private readonly metrics: OutboxMetrics,
  ) {}

  consume(job: DeliveryJob): Promise<void> {
    const attributes = { tenant_id: job.tenantId, event_id: job.eventId };
    return withSpan('outbox.process', attributes, async (span) => {
      try {
        const latency = await this.db.transaction((tx) => this.process(tx, job));
        if (latency !== undefined) {
          this.metrics.observe(latency / 1000);
          span.setAttribute('outbox.latency_ms', latency);
        }
      } catch (error) {
        const changes = { attempts: attempted, lastError: describeFailure(error) };
        await this.db.update(outboxEvents).set(changes).where(pendingEvent(job));
        throw error;
      } finally {
        await this.describeQueue(span);
      }
    });
  }

  // On the job's trace too. A failure to count must not fail a delivery that worked.
  private async describeQueue(span: Span) {
    const depth = await this.metrics.depth().catch(() => undefined);
    if (depth) {
      span.setAttributes({ 'outbox.pending': depth.due, 'outbox.failed': depth.failed });
    }
  }

  /** The queue gave up on the event: it stays here as failed, to be looked at and sent back by hand. */
  async deadLetter(job: DeliveryJob) {
    await this.db.update(outboxEvents).set({ status: 'failed' }).where(pendingEvent(job));
  }

  /** Returns how long after it was due the event was delivered, when it was. */
  private async process(tx: Transaction, job: DeliveryJob): Promise<number | undefined> {
    const [event] = await tx.select().from(outboxEvents).where(pendingEvent(job));
    if (!event) {
      return;
    }
    const handler = this.handlers.get(event.type);
    await handler.lock?.(tx, event);
    // Read again under a row lock: a concurrent delivery or a cancellation may have settled it meanwhile.
    const [current] = await tx.select().from(outboxEvents).where(pendingEvent(job)).for('update');
    if (!current) {
      return;
    }
    const outcome = await handler.handle(tx, current);
    const own = and(eq(outboxEvents.tenantId, job.tenantId), eq(outboxEvents.id, job.eventId));
    await tx.update(outboxEvents).set(this.settled(outcome)).where(own);
    return outcome === 'sent' ? this.clock.now().getTime() - current.dueAt.getTime() : undefined;
  }

  private settled(outcome: Outcome) {
    const processedAt = this.clock.now();
    if (outcome === 'sent') {
      return { status: 'processed' as const, processedAt, attempts: attempted, lastError: null };
    }
    if (outcome === 'skipped') {
      return { status: 'cancelled' as const, processedAt };
    }
    return { dueAt: outcome.retryAt, dispatchedAt: null };
  }
}
