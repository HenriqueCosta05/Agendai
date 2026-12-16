import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { HealthService } from './health.service.js';

@Public()
@Controller()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  // Liveness only says the process answers. A database outage must not make the platform restart it.
  @Get('health')
  @SkipThrottle()
  @ApiOperation({ summary: 'Liveness: the process answers' })
  health() {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness: the database answers' })
  @ApiResponse({ status: 503, description: 'DATABASE_UNAVAILABLE' })
  async ready() {
    await this.healthService.assertReady();
    return { status: 'ready' };
  }
}
