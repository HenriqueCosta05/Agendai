import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Gauge, Histogram, type Registry } from '@prometheus-io/client';
import { inArray, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { WORKER_DB } from '../../shared/database/connections.js';
import { outboxEvents } from '../../shared/database/schema.js';
import { Clock } from '../../shared/time/clock.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { describeFailure } from './failure.js';

export interface QueueDepth {
  due: number;
  scheduled: number;
  failed: number;
}

type ReadDepth = () => Promise<QueueDepth>;

const latencyHistogram = (registry: Registry) =>
  new Histogram({
    name: 'agendai_outbox_processing_seconds',
    help: 'Time from when an event was due until it was delivered',
    buckets: [0.5, 1, 5, 10, 30, 60, 300, 900, 3600],
    registers: [registry],
  });

const pendingGauge = (registry: Registry, read: ReadDepth) =>
  new Gauge({
    name: 'agendai_outbox_pending_events',
    help: 'Events not yet delivered: due now, or scheduled for later',
    labelNames: ['state'],
    registers: [registry],
    async collect() {
      const depth = await read().catch(() => undefined);
      if (depth) {
        this.set({ state: 'due' }, depth.due);
        this.set({ state: 'scheduled' }, depth.scheduled);
      }
    },
  });

const failedGauge = (registry: Registry, read: ReadDepth) =>
  new Gauge({
    name: 'agendai_outbox_failed_events',
    help: 'Events dead-lettered after the last attempt',
    registers: [registry],
    async collect() {
      const depth = await read().catch(() => undefined);
      if (depth) {
        this.set(depth.failed);
      }
    },
  });

const countWhere = (condition: SQL) => sql<number>`count(*) FILTER (WHERE ${condition})::int`;

/** The queue's pending and failed counts, read from the outbox, and how long deliveries take. */
@Injectable()
export class OutboxMetrics {
  private readonly logger = new Logger('Outbox');
  private reading?: Promise<QueueDepth>;
  private readonly latency: Histogram;

  constructor(
    @InjectDrizzle(WORKER_DB) private readonly db: NodePgDatabase,
    private readonly clock: Clock,
    { registry }: MetricsService,
  ) {
    this.latency = latencyHistogram(registry);
    pendingGauge(registry, () => this.depth());
    failedGauge(registry, () => this.depth());
  }

  observe(seconds: number) {
    this.latency.observe(seconds);
  }

  // Concurrent readers share one query: /metrics is public and not rate limited.
  depth(): Promise<QueueDepth> {
    this.reading ??= this.count()
      .catch((error: unknown) => {
        this.logger.warn(`Queue depth unavailable: ${describeFailure(error)}`);
        throw error;
      })
      .finally(() => (this.reading = undefined));
    return this.reading;
  }

  private async count(): Promise<QueueDepth> {
    const now = this.clock.now().toISOString();
    const [depth] = await this.db
      .select({
        due: countWhere(sql`${outboxEvents.status} = 'pending' AND ${outboxEvents.dueAt} <= ${now}`),
        scheduled: countWhere(sql`${outboxEvents.status} = 'pending' AND ${outboxEvents.dueAt} > ${now}`),
        failed: countWhere(sql`${outboxEvents.status} = 'failed'`),
      })
      .from(outboxEvents)
      .where(inArray(outboxEvents.status, ['pending', 'failed']));
    return depth;
  }
}
