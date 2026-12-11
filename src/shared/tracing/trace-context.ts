import { context, propagation, ROOT_CONTEXT } from '@opentelemetry/api';

/** The W3C `traceparent` of the work in progress, to store beside something that happens later. */
export const currentTraceParent = (): string | null => {
  const carrier: { traceparent?: string } = {};
  propagation.inject(context.active(), carrier);
  return carrier.traceparent ?? null;
};

/** Runs `work` as part of the trace that stored `traceParent`. Without one it starts its own. */
export const continueTrace = <T>(traceParent: string | null | undefined, work: () => T): T =>
  traceParent ? context.with(propagation.extract(ROOT_CONTEXT, { traceparent: traceParent }), work) : work();
