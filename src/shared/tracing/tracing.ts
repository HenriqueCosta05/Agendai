import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor, NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import type { Env } from '../config/env.schema.js';

/** Registers the OpenTelemetry SDK only when a collector is configured. The exporter reads the endpoint itself. */
@Injectable()
export class Tracing implements OnApplicationShutdown {
  private readonly provider?: NodeTracerProvider;

  constructor(config: ConfigService<Env, true>) {
    if (!config.get('OTEL_EXPORTER_OTLP_ENDPOINT', { infer: true })) {
      return;
    }
    const spanProcessors = [new BatchSpanProcessor(new OTLPTraceExporter())];
    this.provider = new NodeTracerProvider({ spanProcessors });
    this.provider.register();
  }

  async onApplicationShutdown() {
    await this.provider?.shutdown();
  }
}
