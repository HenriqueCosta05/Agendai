import { and, asc, eq, sql } from 'drizzle-orm';
import {
  NOTIFICATION_CHANNELS,
  NotificationChannel,
  type Notification,
} from '../../../src/features/notifications/notification.js';
import { OutboxWorker } from '../../../src/features/outbox/outbox.worker.js';
import { outboxEvents, users } from '../../../src/shared/database/schema.js';
import { startApi, type Api } from './api.js';

/** Keeps what would have been sent, and can be told to fail before or after the message leaves. */
export class RecordingChannel extends NotificationChannel {
  sent: Notification[] = [];
  attempts = 0;
  failure?: 'before-send' | 'after-send';
  /** While set, a send does not finish: a slow mail server. */
  hold?: Promise<void>;

  async send(notification: Notification) {
    this.attempts += 1;
    await this.hold;
    if (this.failure !== 'before-send') {
      this.sent.push(notification);
    }
    if (this.failure) {
      throw new Error(`refused ${notification.recipient.email}`);
    }
  }

  to(email: string) {
    return this.sent.filter((notification) => notification.recipient.email === email);
  }
}

export const startOutbox = async () => {
  const channel = new RecordingChannel();
  const api = await startApi((builder) => builder.overrideProvider(NOTIFICATION_CHANNELS).useValue([channel]));
  const worker = api.app.get(OutboxWorker, { strict: false });
  const queue = await worker.queue();
  // One database serves every file: events and jobs left by earlier ones are not this file's business.
  await api.db.delete(outboxEvents);
  await api.db.execute(sql`DELETE FROM pgboss.job`);
  return { api, channel, worker, queue };
};

export const emailOf = async (api: Api, userId: string) => {
  const [{ email }] = await api.db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  return email;
};

export const eventsOf = (api: Api, tenantId: string, aggregateId: string) =>
  api.db
    .select()
    .from(outboxEvents)
    .where(and(eq(outboxEvents.tenantId, tenantId), eq(outboxEvents.aggregateId, aggregateId)))
    .orderBy(asc(outboxEvents.dueAt));

// The queue times retries and expiry on the database clock. Moving its rows back stands in for waiting.
export const skipBackoff = (api: Api) => api.db.execute(sql`UPDATE pgboss.job SET start_after = now()`);

export const abandonActiveJobs = async (api: Api) => {
  await api.db.execute(sql`UPDATE pgboss.job SET started_on = now() - interval '1 hour' WHERE state = 'active'`);
  // Both marks: a supervise() of the last minute would otherwise make the next one skip the queue.
  await api.db.execute(sql`UPDATE pgboss.queue SET monitor_on = NULL, monitor_claim_on = NULL`);
};
