import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TenantRateLimitGuard } from './tenant-rate-limit.guard.js';

/** Import it after authentication: global guards run in the order their modules are imported. */
@Module({ providers: [{ provide: APP_GUARD, useClass: TenantRateLimitGuard }] })
export class TenantRateLimitModule {}
