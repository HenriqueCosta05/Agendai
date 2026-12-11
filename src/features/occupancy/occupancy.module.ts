import { Module } from '@nestjs/common';
import { OccupancyController } from './occupancy.controller.js';
import { OccupancyService } from './occupancy.service.js';

@Module({ controllers: [OccupancyController], providers: [OccupancyService] })
export class OccupancyModule {}
