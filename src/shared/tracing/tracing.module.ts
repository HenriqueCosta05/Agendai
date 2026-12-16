import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { HttpTelemetryMiddleware } from './http-telemetry.middleware.js';
import { RequestIdMiddleware } from './request-id.middleware.js';
import { Tracing } from './tracing.js';

@Module({
  providers: [Tracing],
  exports: [Tracing],
})
export class TracingModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware, HttpTelemetryMiddleware).forRoutes('*path');
  }
}
