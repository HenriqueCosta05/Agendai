import { Injectable, Logger, type BeforeApplicationShutdown, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PgBoss } from 'pg-boss';
import type { Env } from '../../shared/config/env.schema.js';
import { describeFailure } from './failure.js';
import { OutboxConsumer } from './outbox.consumer.js';
import { OutboxRelay } from './outbox.relay.js';
import { DEAD_QUEUE, OUTBOX_QUEUE, OUTBOX_QUEUE_OPTIONS, type DeliveryJob } from './queues.js';

const POLL_MS = 5_000;
const MAX_JOBS_PER_PASS = 100;

type Work = (job: DeliveryJob) => Promise<void>;

@Injectable()
export class OutboxWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Outbox');
  private starting?: Promise<PgBoss>;
  private pass?: Promise<void>;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly relay: OutboxRelay,
    private readonly consumer: OutboxConsumer,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('WORKER_ENABLED', { infer: true }) === 'true') {
      this.timer = setInterval(() => this.poll(), POLL_MS);
    }
  }

  async beforeApplicationShutdown() {
    clearInterval(this.timer);
    await this.pass;
    const boss = await this.starting?.catch(() => undefined);
    await boss?.stop({ graceful: true });
  }

  /** One pass: queue what is due, deliver what is queued, record what the queue gave up on. */
  async runOnce() {
    const boss = await this.queue();
    await this.relay.dispatchDue(boss);
    await this.drain(boss, OUTBOX_QUEUE, (job) => this.consumer.consume(job));
    await this.drain(boss, DEAD_QUEUE, (job) => this.consumer.deadLetter(job));
  }

  /** The queue, started on first use, so a process without a worker never touches it. */
  queue(): Promise<PgBoss> {
    this.starting ??= this.start().catch((error: unknown) => {
      this.starting = undefined;
      throw error;
    });
    return this.starting;
  }

  private poll() {
    this.pass ??= this.runOnce()
      .catch((error: unknown) => this.logger.error(describeFailure(error)))
      .finally(() => (this.pass = undefined));
  }

  private async start() {
    const connectionString = this.config.get('DATABASE_URL', { infer: true });
    const boss = new PgBoss({ connectionString, schedule: false, max: 2 });
    boss.on('error', (error) => this.logger.error(describeFailure(error)));
    await boss.start();
    await boss.createQueue(DEAD_QUEUE);
    await boss.createQueue(OUTBOX_QUEUE, OUTBOX_QUEUE_OPTIONS);
    return boss;
  }

  private async drain(boss: PgBoss, queue: string, work: Work) {
    for (let done = 0; done < MAX_JOBS_PER_PASS; done += 1) {
      const [job] = await boss.fetch<DeliveryJob>(queue, { includeMetadata: true });
      if (!job) {
        return;
      }
      try {
        await work(job.data);
        await boss.complete(queue, job);
      } catch (error) {
        this.logger.warn(JSON.stringify({ event: 'delivery_failed', ...job.data, error: describeFailure(error) }));
        await boss.fail(queue, job, { message: describeFailure(error) });
      }
    }
  }
}
