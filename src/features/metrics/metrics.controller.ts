import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import { ScrapeGuard } from './scrape.guard.js';
import { Public } from '@nestjs/authentication';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { MetricsService } from './metrics.service.js';

// Not a user's sign-in: the scraper has its own token.
@Public()
@SkipThrottle()
@UseGuards(ScrapeGuard)
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get()
  async scrape(@Res({ passthrough: true }) response: Response) {
    response.setHeader('Content-Type', this.metricsService.contentType);
    return this.metricsService.render();
  }
}
