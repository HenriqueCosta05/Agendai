import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessPolicy } from '../auth/access.policy.js';
import type { User } from '../users/user.js';
import * as docs from './schedules.docs.js';
import { replaceScheduleSchema, type ReplaceScheduleDto } from './schedules.schemas.js';
import { WeeklyScheduleService } from './weekly-schedule.service.js';

const uuid = new ParseUUIDPipe();

// Ids are lower-cased as PostgreSQL writes them: the agenda lock is keyed on the text of the id.

@ApiTags('schedules')
@ApiBearerAuth()
@Controller('professionals/:professionalId')
export class SchedulesController {
  constructor(private readonly weekly: WeeklyScheduleService) {}

  @Get('schedule')
  @Can(AccessPolicy, 'readAgenda')
  @docs.GetScheduleDocs()
  getSchedule(@CurrentUser() user: User, @Param('professionalId', uuid) id: string) {
    return this.weekly.get(user, id.toLowerCase());
  }

  @Put('schedule')
  @Can(AccessPolicy, 'manage')
  @docs.ReplaceScheduleDocs()
  replaceSchedule(
    @CurrentUser() user: User,
    @Param('professionalId', uuid) id: string,
    @Body({ schema: replaceScheduleSchema }) body: ReplaceScheduleDto,
  ) {
    return this.weekly.replace(user.tenantId, id.toLowerCase(), body);
  }
}
