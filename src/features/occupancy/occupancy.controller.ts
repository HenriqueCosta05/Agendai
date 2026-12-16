import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { AccessPolicy } from '../auth/access.policy.js';
import type { User } from '../users/user.js';
import { ApiOccupancy } from './occupancy.docs.js';
import { occupancyQuerySchema, type OccupancyQuery } from './occupancy.schemas.js';
import { OccupancyService } from './occupancy.service.js';

// A controller of its own: GET /metrics beside it is public to the scraper, and this must not be.
@Controller('metrics/occupancy')
export class OccupancyController {
  constructor(private readonly occupancyService: OccupancyService) {}

  @Get()
  @Can(AccessPolicy, 'manage')
  @ApiOccupancy()
  report(@CurrentUser() admin: User, @Query({ schema: occupancyQuerySchema }) query: OccupancyQuery) {
    return this.occupancyService.report(admin.tenantId, query);
  }
}
