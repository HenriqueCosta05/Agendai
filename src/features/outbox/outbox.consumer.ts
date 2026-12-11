import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Span } from '@opentelemetry/api';
import { and, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { WORKER_DB } from '../../shared/database/connections.js';
import { runInScope } from '../../shared/database/db-scope.js';
import { outboxEvents } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { OutboxHandlers, type Delivery, type Outcome } from '../../shared/outbox/outbox.handlers.js';
import type { OutboxEvent } from '../../shared/outbox/outbox.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import { describeFailure } from './failure.js';
import { OutboxMetrics } from './outbox.metrics.js';
import type { DeliveryJob } from './queues.js';

// Longer than a send may take (30 seconds), shorter than the job's expiry, which redelivers a dead worker's job.
const CLAIM_MS = 60_000;

const eventOf = ({ tenantId, eventId }: DeliveryJob) =>
  and(eq(outboxEvents.tenantId, tenantId), eq(outboxEvents.id, eventId));

const pendingEvent = (job: DeliveryJob) => and(eventOf(job), eq(outboxEvents.status, 'pending'));

const attempted = sql`${outboxEvents.attempts} + 1`;

interface Prepared {
  event: OutboxEvent;
  result: Outcome | Delivery;
}

const isDelivery = (result: Outcome | Delivery): result is Delivery =>
  typeof result === 'object' && 'deliver' in result;

/** Delivers one event. The event row is the record that deduplicates by event id: only a pending one runs. */
@Injectable()
export class OutboxConsumer {
  constructor(
    @InjectDrizzle(WORKER_DB) private readonly db: NodePgDatabase,
    private readonly handlers: OutboxHandlers,
    private readonly clock: Clock,
    private readonly metrics: OutboxMetrics,
  ) {}

  // The tenant is set before the first query, so a handler reads that tenant's rows and no other.
  consume(job: DeliveryJob): Promise<void> {
    return runInScope({ tenantId: job.tenantId }, () => this.process(job));
  }

  private process(job: DeliveryJob): Promise<void> {
    const attributes = { tenant_id: job.tenantId, event_id: job.eventId };
    return withSpan('outbox.process', attributes, async (span) => {
      let claimed = false;
      try {
        const prepared = await this.db.transaction((tx) => this.prepare(tx, job));
        if (prepared) {
          claimed = isDelivery(prepared.result);
          await this.complete(job, prepared, span);
        }
      } catch (error) {
        await this.recordFailure(job, error, claimed);
        throw error;
      } finally {
        await this.describeQueue(span);
      }
    });
  }

  /** The queue gave up on the event: it stays here as failed, to be looked at and sent back by hand. */
  async deadLetter(job: DeliveryJob) {
    await this.db.update(outboxEvents).set({ status: 'failed' }).where(pendingEvent(job));
  }

  // Everything that needs a lock happens here, and the transaction ends before anything is sent.
  private async prepare(tx: Transaction, job: DeliveryJob): Promise<Prepared | undefined> {
    const event = await this.lockPending(tx, job);
    if (!event) {
      return;
    }
    // Another delivery is sending it. If that one dies, the relay queues the event again after its claim.
    if (event.claimedUntil && event.claimedUntil > this.clock.now()) {
      await tx.update(outboxEvents).set({ dispatchedAt: null }).where(eventOf(job));
      return;
    }
    const result = await this.handlers.get(event.type).handle(tx, event);
    const claim = { claimedUntil: new Date(this.clock.now().getTime() + CLAIM_MS) };
    await tx
      .update(outboxEvents)
      .set(isDelivery(result) ? claim : this.settled(result))
      .where(eventOf(job));
    return { event, result };
  }

  private async lockPending(tx: Transaction, job: DeliveryJob) {
    const [event] = await tx.select().from(outboxEvents).where(pendingEvent(job));
    if (!event) {
      return;
    }
    await this.handlers.get(event.type).lock?.(tx, event);
    // Read again under a row lock: a concurrent delivery or a cancellation may have settled it meanwhile.
    const [current] = await tx.select().from(outboxEvents).where(pendingEvent(job)).for('update');
    return current;
  }

  private async complete(job: DeliveryJob, { event, result }: Prepared, span: Span) {
    if (isDelivery(result)) {
      await result.deliver();
      // Not only while pending: a cancellation may have marked it during the send, and it did go out.
      await this.db.update(outboxEvents).set(this.settled('sent')).where(eventOf(job));
    } else if (result !== 'sent') {
      return;
    }
    const latency = this.clock.now().getTime() - event.dueAt.getTime();
    this.metrics.observe(latency / 1000);
    span.setAttribute('outbox.latency_ms', latency);
  }

  // The claim is released only by the delivery that made it, so the retry can start at once.
  private async recordFailure(job: DeliveryJob, error: unknown, claimed: boolean) {
    const changes = { attempts: attempted, lastError: describeFailure(error) };
    const released = claimed ? { claimedUntil: null } : {};
    await this.db
      .update(outboxEvents)
      .set({ ...changes, ...released })
      .where(pendingEvent(job));
  }

  private settled(outcome: Outcome) {
    const processedAt = this.clock.now();
    if (outcome === 'sent') {
      return { status: 'processed' as const, processedAt, attempts: attempted, lastError: null, claimedUntil: null };
    }
    if (outcome === 'skipped') {
      return { status: 'cancelled' as const, processedAt };
    }
    return { dueAt: outcome.retryAt, dispatchedAt: null };
  }

  // On the job's trace too. A failure to count must not fail a delivery that worked.
  private async describeQueue(span: Span) {
    const depth = await this.metrics.depth().catch(() => undefined);
    if (depth) {
      span.setAttributes({ 'outbox.pending': depth.due, 'outbox.failed': depth.failed });
    }
  }
}
