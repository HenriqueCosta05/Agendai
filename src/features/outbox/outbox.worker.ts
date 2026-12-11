import { Injectable, Logger, type BeforeApplicationShutdown, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PgBoss } from 'pg-boss';
import type { Env } from '../../shared/config/env.schema.js';
import { workerDatabaseUrl } from '../../shared/database/connections.js';
import { Clock } from '../../shared/time/clock.js';
import { describeFailure } from './failure.js';
import { OutboxConsumer } from './outbox.consumer.js';
import { OutboxRelay } from './outbox.relay.js';
import { DEAD_QUEUE, OUTBOX_QUEUE, type DeliveryJob } from './queues.js';

const POLL_MS = 5_000;
const MAX_JOBS_PER_PASS = 100;

type Work = (job: DeliveryJob) => Promise<void>;
type Pass = { boss: PgBoss; outOfTime: () => boolean };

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
    private readonly clock: Clock,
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
  async runOnce(outOfTime: () => boolean = () => false): Promise<number> {
    const boss = await this.queue();
    await this.relay.dispatchDue(boss);
    const delivered = await this.drain({ boss, outOfTime }, OUTBOX_QUEUE, (job) => this.consumer.consume(job));
    const given = await this.drain({ boss, outOfTime }, DEAD_QUEUE, (job) => this.consumer.deadLetter(job));
    return delivered + given;
  }

  // For a platform that gives no time between requests: passes until nothing is due or the budget is spent.
  async runUntilEmpty(budgetMs: number) {
    const deadline = this.clock.now().getTime() + budgetMs;
    const outOfTime = () => this.clock.now().getTime() >= deadline;
    const boss = await this.queue();
    // Returns the jobs of an instance that died: the library's own timer may never have run here.
    await boss.supervise(OUTBOX_QUEUE);
    let processed = 0;
    let handled: number;
    do {
      handled = await this.runOnce(outOfTime);
      processed += handled;
    } while (handled > 0 && !outOfTime());
    return { processed, outOfTime: outOfTime() };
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
      .then(() => undefined)
      .catch((error: unknown) => this.logger.error(describeFailure(error)))
      .finally(() => (this.pass = undefined));
  }

  private async start() {
    const connectionString = workerDatabaseUrl(this.config);
    // The migration job owns the queue's schema and queues: this role cannot create either.
    const boss = new PgBoss({ connectionString, schedule: false, migrate: false, createSchema: false, max: 2 });
    boss.on('error', (error) => this.logger.error(describeFailure(error)));
    await boss.start();
    return boss;
  }

  private async drain({ boss, outOfTime }: Pass, queue: string, work: Work) {
    let done = 0;
    for (; done < MAX_JOBS_PER_PASS && !outOfTime(); done += 1) {
      const [job] = await boss.fetch<DeliveryJob>(queue, { includeMetadata: true });
      if (!job) {
        break;
      }
      try {
        await work(job.data);
        await boss.complete(queue, job);
      } catch (error) {
        this.logger.warn(JSON.stringify({ event: 'delivery_failed', ...job.data, error: describeFailure(error) }));
        await boss.fail(queue, job, { message: describeFailure(error) });
      }
    }
    return done;
  }
}
