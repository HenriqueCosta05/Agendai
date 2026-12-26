import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessPolicy } from '../auth/access.policy.js';
import type { User } from '../users/user.js';
import * as docs from './schedules.docs.js';
import {
  createTimeOffSchema,
  listTimeOffSchema,
  replaceScheduleSchema,
  type CreateTimeOffDto,
  type ListTimeOffQuery,
  type ReplaceScheduleDto,
} from './schedules.schemas.js';
import { TimeOffService } from './time-off.service.js';
import { WeeklyScheduleService } from './weekly-schedule.service.js';

const uuid = new ParseUUIDPipe();

// Ids are lower-cased as PostgreSQL writes them: the agenda lock is keyed on the text of the id.

@ApiTags('schedules')
@ApiBearerAuth()
@Controller('professionals/:professionalId')
export class SchedulesController {
  constructor(
    private readonly weekly: WeeklyScheduleService,
    private readonly timeOff: TimeOffService,
  ) {}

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

  @Get('time-off')
  @Can(AccessPolicy, 'readAgenda')
  @docs.ListTimeOffDocs()
  listTimeOff(
    @CurrentUser() user: User,
    @Param('professionalId', uuid) id: string,
    @Query({ schema: listTimeOffSchema }) query: ListTimeOffQuery,
  ) {
    return this.timeOff.list(user, id.toLowerCase(), query);
  }

  @Post('time-off')
  @Can(AccessPolicy, 'manage')
  @docs.CreateTimeOffDocs()
  createTimeOff(
    @CurrentUser() user: User,
    @Param('professionalId', uuid) id: string,
    @Body({ schema: createTimeOffSchema }) body: CreateTimeOffDto,
  ) {
    return this.timeOff.create(user.tenantId, id.toLowerCase(), body);
  }

  @Delete('time-off/:timeOffId')
  @HttpCode(204)
  @Can(AccessPolicy, 'manage')
  @docs.RemoveTimeOffDocs()
  removeTimeOff(
    @CurrentUser() user: User,
    @Param('professionalId', uuid) id: string,
    @Param('timeOffId', uuid) timeOffId: string,
  ) {
    return this.timeOff.remove(user.tenantId, id.toLowerCase(), timeOffId);
  }
}
