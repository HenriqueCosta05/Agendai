import { Catch, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { currentRequestId } from '../tracing/request-context.js';
import { toProblem } from './problem-details.js';

// Headers a guard or interceptor already set, such as WWW-Authenticate and Retry-After, stay on the response.
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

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

  private report(exception: unknown) {
    const stack = exception instanceof Error ? exception.stack : String(exception);
    this.logger.error(`Request ${currentRequestId() ?? 'unknown'} failed`, stack);
  }
}
