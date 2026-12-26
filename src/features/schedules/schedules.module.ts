import { Module } from '@nestjs/common';
import { ProfessionalAgenda } from './professional-agenda.js';
import { SchedulesController } from './schedules.controller.js';
import { TimeOffService } from './time-off.service.js';
import { WeeklyScheduleService } from './weekly-schedule.service.js';

@Module({
  controllers: [SchedulesController],
  providers: [ProfessionalAgenda, WeeklyScheduleService, TimeOffService],
})
export class SchedulesModule {}
