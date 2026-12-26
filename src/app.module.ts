import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { DatabaseModule } from './shared/database/database.module.js';
import { AuthModule } from './features/auth/auth.module.js';
import { AvailabilityModule } from './features/availability/availability.module.js';
import { BookingsModule } from './features/bookings/bookings.module.js';
import { ClassesModule } from './features/classes/classes.module.js';
import { HealthModule } from './features/health/health.module.js';
import { PaymentsModule } from './features/payments/payments.module.js';
import { OccupancyModule } from './features/occupancy/occupancy.module.js';
import { MetricsModule } from './features/metrics/metrics.module.js';
import { NotificationsModule } from './features/notifications/notifications.module.js';
import { OutboxModule } from './features/outbox/outbox.module.js';
import { OutboxHandlersModule } from './shared/outbox/outbox.handlers.js';
import { ProfessionalsModule } from './features/professionals/professionals.module.js';
import { SchedulesModule } from './features/schedules/schedules.module.js';
import { ServicesModule } from './features/services/services.module.js';
import { UnitsModule } from './features/units/units.module.js';
import { UsersModule } from './features/users/users.module.js';
import { validateEnv, type Env } from './shared/config/env.schema.js';
import { ProblemDetailsFilter } from './shared/errors/problem-details.filter.js';
import { ErrorReporterModule } from './shared/errors/error-reporter.js';
import { IdempotencyStoreModule } from './shared/idempotency/idempotency-store.module.js';
import { ObserveModule } from './shared/observe/observe.js';
import { RateLimitModule } from './shared/rate-limit/rate-limit.module.js';
import { TenantRateLimitModule } from './shared/rate-limit/tenant-rate-limit.module.js';
import { TimeModule } from './shared/time/time.module.js';
import { TracingModule } from './shared/tracing/tracing.module.js';

@Module({
  imports: [
    ObserveModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        serviceId: 'agendai-api',
        appKey: config.get('OBSERVE_APP_KEY', { infer: true }),
        appSecret: config.get('OBSERVE_APP_SECRET', { infer: true }),
      }),
    }),
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    DatabaseModule,
    RateLimitModule,
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          issuer: 'agendai-api',
          audience: 'agendai-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    AuthorizationModule.forRoot(),
    TenantRateLimitModule,
    TimeModule,
    TracingModule,
    ErrorReporterModule,
    IdempotencyStoreModule,
    OutboxHandlersModule,
    NotificationsModule,
    OutboxModule,
    UsersModule,
    AuthModule,
    UnitsModule,
    AvailabilityModule,
    BookingsModule,
    ClassesModule,
    ServicesModule,
    ProfessionalsModule,
    SchedulesModule,
    MetricsModule,
    HealthModule,
    PaymentsModule,
    OccupancyModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
  ],
})
export class AppModule {}
