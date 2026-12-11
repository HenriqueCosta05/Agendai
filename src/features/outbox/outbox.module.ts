import { Module } from '@nestjs/common';
import { MetricsModule } from '../metrics/metrics.module.js';
import { OutboxMetrics } from './outbox.metrics.js';
import { OutboxConsumer } from './outbox.consumer.js';
import { OutboxRelay } from './outbox.relay.js';
import { OutboxWorker } from './outbox.worker.js';

@Module({
  imports: [MetricsModule],
  providers: [OutboxMetrics, OutboxRelay, OutboxConsumer, OutboxWorker],
  exports: [OutboxWorker],
})
export class OutboxModule {}
