import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, count, eq, gt, inArray } from 'drizzle-orm';
import type { Env } from '../../shared/config/env.schema.js';
import { outboxEvents } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { REMINDER } from '../../shared/outbox/reminders.js';
import { OFFERED } from '../../shared/outbox/waitlist-events.js';
import { Clock } from '../../shared/time/clock.js';
import { NOTIFICATION_CHANNELS, type Notification, type NotificationChannel } from './notification.js';

const HOUR_MS = 60 * 60 * 1000;
const RETRY_WHEN_LIMITED_MS = 5 * 60 * 1000;
export const NOTIFICATION_TYPES = [REMINDER, OFFERED];

@Injectable()
export class Notifier {
  constructor(
    @Inject(NOTIFICATION_CHANNELS) private readonly channels: NotificationChannel[],
    private readonly config: ConfigService<Env, true>,
    private readonly clock: Clock,
  ) {}

  /** The send through every channel, unless the tenant used up its hour: then when to try again. */
  async prepare(tx: Transaction, tenantId: string, notification: Notification) {
    if (await this.isLimited(tx, tenantId)) {
      return { retryAt: new Date(this.clock.now().getTime() + RETRY_WHEN_LIMITED_MS) };
    }
    return { deliver: () => this.send(notification) };
  }

  private async send(notification: Notification) {
    for (const channel of this.channels) {
      await channel.send(notification);
    }
  }

  private async isLimited(tx: Transaction, tenantId: string) {
    const since = new Date(this.clock.now().getTime() - HOUR_MS);
    const [{ sent }] = await tx
      .select({ sent: count() })
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.tenantId, tenantId),
          gt(outboxEvents.processedAt, since),
          eq(outboxEvents.status, 'processed'),
          inArray(outboxEvents.type, NOTIFICATION_TYPES),
        ),
      );
    return sent >= this.config.get('MAIL_LIMIT_PER_TENANT_PER_HOUR', { infer: true });
  }
}
