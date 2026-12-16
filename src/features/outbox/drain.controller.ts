import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { ApiOperation } from '@nestjs/swagger';
import type { Env } from '../../shared/config/env.schema.js';
import { ErrorReporter } from '../../shared/errors/error-reporter.js';
import { Tracing } from '../../shared/tracing/tracing.js';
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
    private readonly tracing: Tracing,
    private readonly reporter: ErrorReporter,
  ) {}

  /** Safe to call twice or in parallel: the database hands each due event to one caller. */
  @Post('drain')
  @HttpCode(200)
  @ApiOperation({ summary: 'Deliver what is due, inside this request (scheduler only)' })
  async drain() {
    const budget = this.config.get('DRAIN_BUDGET_SECONDS', { infer: true }) * 1000;
    const result = await this.worker.runUntilEmpty(budget);
    // Sent while the request still has CPU, on a platform that gives none afterwards.
    await Promise.all([this.tracing.flush(), this.reporter.flush()]);
    return result;
  }
}
