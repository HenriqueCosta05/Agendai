import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { ApiOperation } from '@nestjs/swagger';
import type { Env } from '../../shared/config/env.schema.js';
import { OutboxWorker } from './outbox.worker.js';
import { SchedulerGuard } from './scheduler.guard.js';

// Public to the application's own sign-in: the caller is the platform's scheduler, checked by its own guard.
@Public()
@UseGuards(SchedulerGuard)
@Controller('internal/outbox')
export class DrainController {
  constructor(
    private readonly worker: OutboxWorker,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Safe to call twice or in parallel: the database hands each due event to one caller. */
  @Post('drain')
  @HttpCode(200)
  @ApiOperation({ summary: 'Deliver what is due, inside this request (scheduler only)' })
  drain() {
    return this.worker.runUntilEmpty(this.config.get('DRAIN_BUDGET_SECONDS', { infer: true }) * 1000);
  }
}
