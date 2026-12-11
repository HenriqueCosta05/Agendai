import { Logger } from '@nestjs/common';
import { InMemorySpanExporter, NodeTracerProvider, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OutboxWorker } from '../../src/features/outbox/outbox.worker.js';
import { outboxEvents } from '../../src/shared/database/schema.js';
import { NOW, startApi, type Api } from './support/api.js';
import { bookingFor, seedTenant } from './support/fixtures.js';

const exporter = new InMemorySpanExporter();
const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
let api: Api;

beforeAll(async () => {
  provider.register();
  api = await startApi();
});

afterAll(async () => {
  await api.close();
  await provider.shutdown();
});

describe('RNF-03 tracing', () => {
  it('puts a 409 in the trace and in the log under one request id', async () => {
    const studio = await seedTenant(api.db);
    const client = await api.as(studio.clientId);
    const body = bookingFor(studio, '2027-04-05T09:00:00+01:00');
    await client.book(body).expect(201);
    const warn = vi.spyOn(Logger.prototype, 'warn');

    await client.book(body).set('x-request-id', 'conflict-1').expect(409).expect('x-request-id', 'conflict-1');

    const log = warn.mock.calls.map(([line]) => String(line)).find((line) => line.includes('booking_conflict'));
    expect(JSON.parse(log!)).toMatchObject({ request_id: 'conflict-1', tenant_id: studio.tenantId });
    const span = exporter.getFinishedSpans().find((found) => found.attributes.request_id === 'conflict-1');
    expect(span).toMatchObject({ name: 'booking.create', status: { code: 2 } });
  });

  it('RNF-15 keeps a booking and the later delivery of its reminder in one trace', async () => {
    const studio = await seedTenant(api.db);
    const client = await api.as(studio.clientId);
    const startsAt = '2027-04-07T09:00:00+01:00';
    await api.db.delete(outboxEvents);
    exporter.reset();

    await client.book(bookingFor(studio, startsAt)).set('x-request-id', 'traced-booking').expect(201);
    api.clock.set('2027-04-06T09:00:00+01:00');
    await api.app.get(OutboxWorker, { strict: false }).runOnce();
    api.clock.set(NOW);

    const spans = exporter.getFinishedSpans();
    const request = spans.find((span) => span.name === 'POST /bookings')!;
    const traceId = request.spanContext().traceId;
    const sameTrace = spans.filter((span) => span.spanContext().traceId === traceId).map((span) => span.name);
    expect(sameTrace).toEqual(
      expect.arrayContaining(['POST /bookings', 'booking.create', 'outbox.process', 'notification.send']),
    );
    expect(request.attributes).toMatchObject({
      'http.response.status_code': 201,
      tenant_id: studio.tenantId,
      request_id: 'traced-booking',
    });
    expect(spans.find((span) => span.name === 'booking.create')!.parentSpanContext?.spanId).toBe(
      request.spanContext().spanId,
    );
    expect(JSON.stringify(spans.map((span) => [span.attributes, span.events]))).not.toContain('@example.test');
  });

  it('traces the availability calculation', async () => {
    const studio = await seedTenant(api.db);
    const admin = await api.as(studio.adminId);

    await admin.get(`/units/${studio.unitId}/availability?from=2027-04-05&to=2027-04-05`).expect(200);

    expect(exporter.getFinishedSpans().map((span) => span.name)).toContain('availability.calculate');
  });
});
