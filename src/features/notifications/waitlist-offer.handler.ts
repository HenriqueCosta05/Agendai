import { Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { periodStart } from '../../shared/database/ranges.js';
import {
  classSessions,
  professionals,
  services,
  units,
  users,
  waitlistEntries,
} from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { OutboxHandlers, type Delivery, type OutboxHandler, type Outcome } from '../../shared/outbox/outbox.handlers.js';
import type { OutboxEvent } from '../../shared/outbox/outbox.js';
import { OFFERED } from '../../shared/outbox/waitlist-events.js';
import { Clock } from '../../shared/time/clock.js';
import { offerMessage } from './messages.js';
import { Notifier } from './notifier.js';

const columns = {
  status: waitlistEntries.status,
  expiresAt: waitlistEntries.expiresAt,
  email: users.email,
  startsAt: periodStart(classSessions.period),
  service: services.name,
  unit: units.name,
  timeZone: units.timezone,
};

const findOffer = async (tx: Transaction, { tenantId, aggregateId }: OutboxEvent) => {
  const [offer] = await tx
    .select(columns)
    .from(waitlistEntries)
    .innerJoin(users, eq(users.id, waitlistEntries.clientId))
    .innerJoin(classSessions, eq(classSessions.id, waitlistEntries.sessionId))
    .innerJoin(services, eq(services.id, classSessions.serviceId))
    .innerJoin(professionals, eq(professionals.id, classSessions.professionalId))
    .innerJoin(units, eq(units.id, professionals.unitId))
    .where(and(eq(waitlistEntries.tenantId, tenantId), eq(waitlistEntries.id, aggregateId)));
  return offer;
};

@Injectable()
export class WaitlistOfferHandler implements OutboxHandler, OnModuleInit {
  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly notifier: Notifier,
    private readonly clock: Clock,
  ) {}

  onModuleInit() {
    this.handlers.register(OFFERED, this);
  }

  async handle(tx: Transaction, event: OutboxEvent): Promise<Outcome | Delivery> {
    const offer = await findOffer(tx, event);
    if (offer?.status !== 'offered' || offer.expiresAt! <= this.clock.now()) {
      return 'skipped';
    }
    const message = offerMessage(offer, offer.expiresAt!);
    return this.notifier.prepare(tx, event.tenantId, { id: event.id, recipient: { email: offer.email }, ...message });
  }
}
