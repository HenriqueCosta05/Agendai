import { Module } from '@nestjs/common';
import { TracingModule } from '../../shared/tracing/tracing.module.js';
import { MetricsModule } from '../metrics/metrics.module.js';
import { DrainController } from './drain.controller.js';
import { GoogleKeys, SchedulerGuard } from './scheduler.guard.js';
import { OutboxMetrics } from './outbox.metrics.js';
import { OutboxConsumer } from './outbox.consumer.js';
import { OutboxRelay } from './outbox.relay.js';
import { OutboxWorker } from './outbox.worker.js';

@Module({
  imports: [MetricsModule, TracingModule],
  controllers: [DrainController],
  providers: [OutboxMetrics, OutboxRelay, OutboxConsumer, OutboxWorker, GoogleKeys, SchedulerGuard],
  exports: [OutboxWorker],
})
export class OutboxModule {}
