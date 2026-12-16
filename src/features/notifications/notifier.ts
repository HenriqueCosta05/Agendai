import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, count, eq, gt, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Env } from '../../shared/config/env.schema.js';
import { outboxEvents } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { REMINDER } from '../../shared/outbox/reminders.js';
import { OFFERED } from '../../shared/outbox/waitlist-events.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import { NOTIFICATION_CHANNELS, type Notification, type NotificationChannel } from './notification.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RETRY_WHEN_LIMITED_MS = 5 * 60 * 1000;
export const NOTIFICATION_TYPES = [REMINDER, OFFERED];

@Injectable()
export class Notifier {
  private readonly logger = new Logger('Notifications');

  constructor(
    @Inject(NOTIFICATION_CHANNELS) private readonly channels: NotificationChannel[],
    private readonly config: ConfigService<Env, true>,
    private readonly clock: Clock,
  ) {}

  /** The send through every channel, unless a limit is used up: then when to try again. */
  async prepare(tx: Transaction, tenantId: string, notification: Notification) {
    if ((await this.isTenantLimited(tx, tenantId)) || (await this.isGloballyLimited(tx))) {
      return { retryAt: new Date(this.clock.now().getTime() + RETRY_WHEN_LIMITED_MS) };
    }
    return { deliver: () => this.send(notification) };
  }

  // No recipient on the span: only the id of the event that is being delivered.
  private send(notification: Notification) {
    return withSpan('notification.send', { event_id: notification.id }, async () => {
      for (const channel of this.channels) {
        await channel.send(notification);
      }
    });
  }

  private async isTenantLimited(tx: Transaction, tenantId: string) {
    const used = await this.used(tx, HOUR_MS, eq(outboxEvents.tenantId, tenantId));
    return used >= this.config.get('MAIL_LIMIT_PER_TENANT_PER_HOUR', { infer: true });
  }

  // Sign-up is open and unverified, so one cap covers every tenant. Deliveries take turns to count it.
  private async isGloballyLimited(tx: Transaction) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('agendai:mail-cap', 0))`);
    const limit = this.config.get('MAIL_LIMIT_GLOBAL_PER_DAY', { infer: true });
    const reached = (await this.used(tx, DAY_MS)) >= limit;
    if (reached) {
      this.logger.warn(`The global limit of ${limit} notifications a day is used up`);
    }
    return reached;
  }

  // Sent in the window, plus those being sent now: otherwise parallel deliveries would all see room.
  private async used(tx: Transaction, windowMs: number, only?: SQL) {
    const now = this.clock.now();
    const sent = and(
      eq(outboxEvents.status, 'processed'),
      gt(outboxEvents.processedAt, new Date(now.getTime() - windowMs)),
    );
    const sending = and(ne(outboxEvents.status, 'processed'), gt(outboxEvents.claimedUntil, now));
    const [{ total }] = await tx
      .select({ total: count() })
      .from(outboxEvents)
      .where(and(only, inArray(outboxEvents.type, NOTIFICATION_TYPES), or(sent, sending)));
    return total;
  }
}
