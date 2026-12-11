import { InMemorySpanExporter, NodeTracerProvider, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { outboxEvents } from '../../src/shared/database/schema.js';
import { bookingFor, seedTenant } from './support/fixtures.js';
import { skipBackoff, startOutbox } from './support/outbox.js';

const exporter = new InMemorySpanExporter();
const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
let outbox: Awaited<ReturnType<typeof startOutbox>>;

beforeAll(async () => {
  provider.register();
  outbox = await startOutbox();
});

afterAll(async () => {
  await outbox.api.close();
  await provider.shutdown();
});

const scrape = async () => (await request(outbox.api.app.getHttpServer()).get('/metrics').expect(200)).text;

const valueOf = (text: string, series: string) =>
  Number(
    text
      .split('\n')
      .find((line) => line.startsWith(`${series} `))
      ?.split(' ')[1],
  );

const processSpans = () => exporter.getFinishedSpans().filter((span) => span.name === 'outbox.process');

describe('RNF-09 queue metrics', () => {
  it('shows pending, failed and latency at /metrics and on the trace of the job', async () => {
    await outbox.api.db.delete(outboxEvents);
    const studio = await seedTenant(outbox.api.db);
    const client = await outbox.api.as(studio.clientId);
    const startsAt = '2027-04-05T09:00:00+01:00';
    await client.book(bookingFor(studio, startsAt)).expect(201);

    const before = await scrape();
    expect(valueOf(before, 'agendai_outbox_pending_events{state="scheduled"}')).toBe(2);
    expect(valueOf(before, 'agendai_outbox_pending_events{state="due"}')).toBe(0);

    // The 24 hour reminder is delivered 90 seconds after it was due.
    outbox.api.clock.set(new Date(Date.parse(startsAt) - 24 * 3_600_000 + 90_000));
    await outbox.worker.runOnce();

    const delivered = await scrape();
    expect(valueOf(delivered, 'agendai_outbox_processing_seconds_count')).toBe(1);
    expect(valueOf(delivered, 'agendai_outbox_processing_seconds_sum')).toBe(90);
    expect(processSpans().at(-1)!.attributes).toMatchObject({
      tenant_id: studio.tenantId,
      'outbox.latency_ms': 90_000,
      'outbox.pending': 0,
      'outbox.failed': 0,
    });

    // The 2 hour reminder fails every attempt.
    outbox.channel.failure = 'before-send';
    outbox.api.clock.set(new Date(Date.parse(startsAt) - 2 * 3_600_000));
    await outbox.worker.runOnce();
    expect(valueOf(await scrape(), 'agendai_outbox_pending_events{state="due"}')).toBe(1);
    for (let attempt = 2; attempt <= 5; attempt += 1) {
      await skipBackoff(outbox.api);
      await outbox.worker.runOnce();
    }

    const dead = await scrape();
    expect(valueOf(dead, 'agendai_outbox_failed_events')).toBe(1);
    expect(valueOf(dead, 'agendai_outbox_pending_events{state="due"}')).toBe(0);
  });
});
