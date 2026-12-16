import { SpanStatusCode, trace, type Attributes, type Span } from '@opentelemetry/api';
import { safeError, safeStack } from '../errors/safe-error.js';
import { currentRequestId } from './request-context.js';

const TRACER = 'agendai';

// Traces leave the process: no query parameter or address goes with them.
const fail = (span: Span, error: unknown) => {
  const { name, message } = safeError(error);
  span.recordException({ name, message, stack: safeStack(error) });
  span.setStatus({ code: SpanStatusCode.ERROR, message });
};

/** Runs `work` inside a span that carries the request id. Without a registered SDK the span does nothing. */
export const withSpan = <T>(name: string, attributes: Attributes, work: (span: Span) => Promise<T>): Promise<T> => {
  const options = { attributes: { ...attributes, request_id: currentRequestId() ?? 'none' } };
  return trace.getTracer(TRACER).startActiveSpan(name, options, async (span) => {
    try {
      return await work(span);
    } catch (error) {
      fail(span, error);
      throw error;
    } finally {
      span.end();
    }
  });
};
