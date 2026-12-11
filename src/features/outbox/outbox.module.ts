import { Module } from '@nestjs/common';
import { OutboxConsumer } from './outbox.consumer.js';
import { OutboxRelay } from './outbox.relay.js';
import { OutboxWorker } from './outbox.worker.js';

@Module({
  providers: [OutboxRelay, OutboxConsumer, OutboxWorker],
  exports: [OutboxWorker],
})
export class OutboxModule {}
