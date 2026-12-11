import { Injectable, type NestMiddleware } from '@nestjs/common';
import { context, metrics, SpanKind, SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import type { NextFunction, Request, Response } from 'express';
import { currentScope } from '../database/db-scope.js';
import { Clock } from '../time/clock.js';
import { currentRequestId } from './request-context.js';

// Probes and scrapes would drown the traffic of users, and hide their errors in the ratio.
const QUIET = new Set(['/health', '/ready', '/metrics']);

const routeOf = (request: Request) => (request.route as { path?: string } | undefined)?.path ?? 'unmatched';

interface Handled {
  request: Request;
  response: Response;
  startedAt: number;
}

/** One server span and one duration sample per request, under the names OpenTelemetry defines for HTTP. */
@Injectable()
export class HttpTelemetryMiddleware implements NestMiddleware {
  constructor(private readonly clock: Clock) {}

  use(request: Request, response: Response, next: NextFunction) {
    if (QUIET.has(request.originalUrl.split('?')[0])) {
      next();
      return;
    }
    const startedAt = this.clock.now().getTime();
    const span = trace.getTracer('agendai').startSpan(request.method, {
      kind: SpanKind.SERVER,
      attributes: { request_id: currentRequestId() ?? 'none' },
    });
    // Held now, filled by authentication later: the tenant is known only then.
    const scope = currentScope();
    response.once('close', () => {
      this.finish(span, { request, response, startedAt });
      if (scope?.tenantId) {
        span.setAttribute('tenant_id', scope.tenantId);
      }
      span.end();
    });
    context.with(trace.setSpan(context.active(), span), next);
  }

  private finish(span: Span, { request, response, startedAt }: Handled) {
    const attributes = {
      'http.request.method': request.method,
      'http.route': routeOf(request),
      'http.response.status_code': response.statusCode,
    };
    span.updateName(`${request.method} ${attributes['http.route']}`);
    span.setAttributes(attributes);
    if (response.statusCode >= 500) {
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    // Read at the time of use: the SDK is registered after the modules are built.
    metrics
      .getMeter('agendai')
      .createHistogram('http.server.request.duration', { unit: 's' })
      .record((this.clock.now().getTime() - startedAt) / 1000, attributes);
  }
}
