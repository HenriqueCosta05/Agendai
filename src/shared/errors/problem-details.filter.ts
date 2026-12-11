import { Catch, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { currentRequestId } from '../tracing/request-context.js';
import { ErrorReporter } from './error-reporter.js';
import { toProblem } from './problem-details.js';
import { safeStack } from './safe-error.js';

// Headers a guard or interceptor already set, such as WWW-Authenticate and Retry-After, stay on the response.
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly reporter: ErrorReporter,
  ) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const body = toProblem(exception);
    if (body.status >= 500) {
      this.report(exception);
    }
    const response = host.switchToHttp().getResponse<unknown>();
    const { httpAdapter } = this.adapterHost;
    if (httpAdapter.isHeadersSent(response)) {
      httpAdapter.end(response);
      return;
    }
    httpAdapter.setHeader(response, 'Content-Type', 'application/problem+json');
    httpAdapter.reply(response, body, body.status);
  }

  // Both the log and Sentry get the message without query parameters or addresses.
  private report(exception: unknown) {
    const requestId = currentRequestId() ?? 'unknown';
    this.logger.error(`Request ${requestId} failed`, safeStack(exception));
    this.reporter.report(exception, { request_id: requestId });
  }
}
