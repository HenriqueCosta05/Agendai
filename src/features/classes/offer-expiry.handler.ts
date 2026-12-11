import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Transaction } from '../../shared/database/transaction.js';
import { OutboxHandlers, type OutboxHandler, type Outcome } from '../../shared/outbox/outbox.handlers.js';
import type { OutboxEvent } from '../../shared/outbox/outbox.js';
import { OFFER_EXPIRES } from '../../shared/outbox/waitlist-events.js';
import { ClassSeats } from './class-seats.js';

const sessionOf = (event: OutboxEvent) => (event.payload as { sessionId: string }).sessionId;

/** Runs when an offer runs out: settling the class lapses it and passes the seat on. */
@Injectable()
export class OfferExpiryHandler implements OutboxHandler, OnModuleInit {
  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly seats: ClassSeats,
  ) {}

  onModuleInit() {
    this.handlers.register(OFFER_EXPIRES, this);
  }

  async lock(tx: Transaction, event: OutboxEvent) {
    await this.seats.lock(tx, event.tenantId, sessionOf(event));
  }

  async handle(tx: Transaction, event: OutboxEvent): Promise<Outcome> {
    await this.seats.settle(tx, await this.seats.lock(tx, event.tenantId, sessionOf(event)));
    return 'sent';
  }
}
