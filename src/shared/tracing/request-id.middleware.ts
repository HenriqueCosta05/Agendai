import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestContext, requestIdFrom } from './request-context.js';

const HEADER = 'x-request-id';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction) {
    const requestId = requestIdFrom(request.headers[HEADER]);
    response.setHeader(HEADER, requestId);
    requestContext.run({ requestId }, next);
  }
}
