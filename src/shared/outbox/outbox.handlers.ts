import { Global, Injectable, Module } from '@nestjs/common';
import type { Transaction } from '../database/transaction.js';
import type { OutboxEvent } from './outbox.js';

/** `sent`: done. `skipped`: nothing to deliver any more. `retryAt`: try again then, without counting a failure. */
export type Outcome = 'sent' | 'skipped' | { retryAt: Date };

/** What leaves the database, such as a mail. It runs after the commit, with no transaction and no lock. */
export interface Delivery {
  deliver(): Promise<void>;
}

export interface OutboxHandler {
  /** Locks what the event is about. It runs before the event row is locked, so lock orders agree. */
  lock?(tx: Transaction, event: OutboxEvent): Promise<void>;
  /** Decides what to do, in a short transaction. It must not talk to anything outside the database. */
  handle(tx: Transaction, event: OutboxEvent): Promise<Outcome | Delivery>;
}

/** Features register the handlers of their event types here, and the worker looks them up. */
@Injectable()
export class OutboxHandlers {
  private readonly handlers = new Map<string, OutboxHandler>();

  register(type: string, handler: OutboxHandler) {
    this.handlers.set(type, handler);
  }

  get(type: string): OutboxHandler {
    const handler = this.handlers.get(type);
    if (!handler) {
      throw new Error(`No handler for outbox event type ${type}`);
    }
    return handler;
  }
}

@Global()
@Module({ providers: [OutboxHandlers], exports: [OutboxHandlers] })
export class OutboxHandlersModule {}
