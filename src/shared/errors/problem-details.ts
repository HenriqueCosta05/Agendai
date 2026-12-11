import { HttpException } from '@nestjs/common';
import { STATUS_CODES } from 'node:http';

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  detail?: string;
  errors?: string[];
  /** The end of a client's block, on CLIENT_SUSPENDED. */
  suspendedUntil?: string;
}

type ErrorBody = { code?: unknown; errorCode?: unknown; message?: unknown; extensions?: Record<string, string> };

// Codes this API documents under another name than the library that raises them.
const RENAMED = new Map([['IDEMPOTENCY_KEY_REUSED', 'IDEMPOTENCY_MISMATCH']]);

const codeFromStatus = (status: number) => (STATUS_CODES[status] ?? 'Error').toUpperCase().replace(/[^A-Z]+/g, '_');

const codeOf = (body: ErrorBody, status: number): string => {
  if (typeof body.code === 'string') {
    return RENAMED.get(body.code) ?? body.code;
  }
  if (typeof body.errorCode === 'string') {
    return body.errorCode.toUpperCase();
  }
  // The validation pipe is the only source of a list of messages.
  return Array.isArray(body.message) ? 'VALIDATION_FAILED' : codeFromStatus(status);
};

const detailsOf = (message: unknown) => {
  if (Array.isArray(message)) {
    return { detail: 'The request is not valid', errors: message.map(String) };
  }
  return typeof message === 'string' ? { detail: message } : {};
};

const build = (status: number, body: ErrorBody): ProblemDetails => {
  const code = codeOf(body, status);
  return {
    type: `urn:agendai:problem:${code.toLowerCase().replaceAll('_', '-')}`,
    title: STATUS_CODES[status] ?? 'Error',
    status,
    code,
    ...detailsOf(body.message),
    ...body.extensions,
  };
};

const bodyOf = (exception: HttpException): ErrorBody => {
  const response = exception.getResponse();
  return typeof response === 'string' ? { message: response } : (response as ErrorBody);
};

// Body parser errors are not HttpExceptions, but carry a 4xx `status` and a message meant for the client.
const clientStatusOf = (error: unknown): number | undefined => {
  const { status, expose } = (error ?? {}) as { status?: unknown; expose?: unknown };
  return expose === true && typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
};

/** The RFC 9457 body for anything thrown while handling a request. Unknown errors reveal nothing. */
export const toProblem = (exception: unknown): ProblemDetails => {
  if (exception instanceof HttpException) {
    return build(exception.getStatus(), bodyOf(exception));
  }
  const status = clientStatusOf(exception);
  if (status) {
    return build(status, { message: (exception as Error).message });
  }
  return build(500, { code: 'INTERNAL_ERROR' });
};
