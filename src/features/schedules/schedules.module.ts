import { Module } from '@nestjs/common';
import { ProfessionalAgenda } from './professional-agenda.js';
import { SchedulesController } from './schedules.controller.js';
import { WeeklyScheduleService } from './weekly-schedule.service.js';

@Module({
  controllers: [SchedulesController],
  providers: [ProfessionalAgenda, WeeklyScheduleService],
})
export class SchedulesModule {}
