import { MailTransport, SmtpTransport } from '@nestjs/mail';
import { eq } from 'drizzle-orm';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OutboxWorker } from '../../src/features/outbox/outbox.worker.js';
import { outboxEvents } from '../../src/shared/database/schema.js';
import { startApi, type Api } from './support/api.js';
import { bookingFor, seedTenant } from './support/fixtures.js';
import { emailOf, eventsOf } from './support/outbox.js';

let mailpit: StartedTestContainer;
let api: Api;

beforeAll(async () => {
  mailpit = await new GenericContainer('axllent/mailpit:v1.27.11').withExposedPorts(1025, 8025).start();
  const url = `smtp://${mailpit.getHost()}:${mailpit.getMappedPort(1025)}`;
  const transport = new SmtpTransport({ url, startTls: 'never' });
  api = await startApi((builder) => builder.overrideProvider(MailTransport).useValue(transport));
  await api.db.delete(outboxEvents);
});

afterAll(async () => {
  await api.close();
  await mailpit.stop();
});

const inbox = async () => {
  const url = `http://${mailpit.getHost()}:${mailpit.getMappedPort(8025)}/api/v1/messages`;
  const { messages } = (await (await fetch(url)).json()) as {
    messages: { Subject: string; MessageID: string; To: { Address: string }[] }[];
  };
  return messages;
};

describe('RNF-08 e-mail over SMTP', () => {
  it('delivers a reminder to Mailpit, and a redelivery carries the same Message-ID', async () => {
    const studio = await seedTenant(api.db);
    const client = await api.as(studio.clientId);
    const startsAt = '2027-04-05T09:00:00+01:00';
    const { body } = await client.book(bookingFor(studio, startsAt)).expect(201);
    api.clock.set(new Date(Date.parse(startsAt) - 24 * 3_600_000));

    await api.app.get(OutboxWorker, { strict: false }).runOnce();

    const [reminder] = await eventsOf(api, studio.tenantId, body.id);
    const [message, ...others] = await inbox();
    expect(others).toEqual([]);
    expect(message.Subject).toBe('Reminder of your booking');
    expect(message.To.map((to) => to.Address)).toEqual([await emailOf(api, studio.clientId)]);

    // As if the process had died after the server accepted the message and before the record was written.
    await api.db.update(outboxEvents).set({ status: 'pending', dispatchedAt: null }).where(eq(outboxEvents.id, reminder.id));
    await api.app.get(OutboxWorker, { strict: false }).runOnce();
    expect((await inbox()).map((received) => received.MessageID)).toEqual([message.MessageID, message.MessageID]);
  });
});
