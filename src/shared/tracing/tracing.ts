import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { metrics } from '@opentelemetry/api';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { defaultResource, resourceFromAttributes } from '@opentelemetry/resources';
import { MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor, NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import type { Env } from '../config/env.schema.js';

/** Registers the OpenTelemetry SDK only when a collector is configured. The exporters read the endpoint themselves. */
@Injectable()
export class Tracing implements OnApplicationShutdown {
  private readonly traces?: NodeTracerProvider;
  private readonly meters?: MeterProvider;

  constructor(config: ConfigService<Env, true>) {
    if (!config.get('OTEL_EXPORTER_OTLP_ENDPOINT', { infer: true })) {
      return;
    }
    const resource = defaultResource().merge(
      resourceFromAttributes({
        'service.name': 'agendai-api',
        'service.version': config.get('APP_RELEASE', { infer: true }),
      }),
    );
    const spanProcessors = [new BatchSpanProcessor(new OTLPTraceExporter(), { scheduledDelayMillis: 1_000 })];
    this.traces = new NodeTracerProvider({ resource, spanProcessors });
    this.traces.register();
    const readers = [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })];
    this.meters = new MeterProvider({ resource, readers });
    metrics.setGlobalMeterProvider(this.meters);
  }

  // A platform that freezes the CPU between requests would hold what is queued until the next one.
  async flush() {
    await Promise.allSettled([this.traces?.forceFlush(), this.meters?.forceFlush()]);
  }

  async onApplicationShutdown() {
    await Promise.allSettled([this.traces?.shutdown(), this.meters?.shutdown()]);
  }
}
