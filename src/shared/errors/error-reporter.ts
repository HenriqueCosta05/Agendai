import { Global, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Sentry from '@sentry/node';
import type { Env } from '../config/env.schema.js';
import { safeError } from './safe-error.js';

// The last gate before the network: nothing about the request, the user or the host goes along.
const scrub = (event: Sentry.ErrorEvent): Sentry.ErrorEvent => {
  delete event.request;
  delete event.user;
  delete event.breadcrumbs;
  delete event.server_name;
  return event;
};

// No integration: the automatic ones collect headers, bodies and queries. Tracing stays with OpenTelemetry.
export const sentryOptions = (dsn: string, release: string): Sentry.NodeOptions => ({
  dsn,
  release,
  defaultIntegrations: false,
  skipOpenTelemetrySetup: true,
  sendDefaultPii: false,
  beforeSend: scrub,
});

/** Sends server errors to Sentry, when a DSN is configured. */
@Injectable()
export class ErrorReporter implements OnApplicationShutdown {
  private readonly enabled: boolean;

  constructor(config: ConfigService<Env, true>) {
    const dsn = config.get('SENTRY_DSN', { infer: true });
    this.enabled = Boolean(dsn);
    if (dsn) {
      Sentry.init(sentryOptions(dsn, config.get('APP_RELEASE', { infer: true })));
    }
  }

  report(error: unknown, tags: Record<string, string> = {}) {
    if (!this.enabled) {
      return;
    }
    const { name, message, frames } = safeError(error);
    const safe = Object.assign(new Error(message), { name, stack: [`${name}: ${message}`, ...frames].join('\n') });
    Sentry.captureException(safe, { tags });
  }

  // A platform that stops the instance gives a few seconds: use some to send what is queued.
  async flush() {
    if (this.enabled) {
      await Sentry.flush(2_000);
    }
  }

  onApplicationShutdown() {
    return this.flush();
  }
}

@Global()
@Module({ providers: [ErrorReporter], exports: [ErrorReporter] })
export class ErrorReporterModule {}
