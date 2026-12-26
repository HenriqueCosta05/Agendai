import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { lockAgenda } from '../../shared/database/agenda-lock.js';
import { schedules } from '../../shared/database/schema.js';
import type { User } from '../users/user.js';
import { ProfessionalAgenda } from './professional-agenda.js';
import type { ReplaceScheduleDto } from './schedules.schemas.js';

const own = (tenantId: string, professionalId: string) =>
  and(eq(schedules.tenantId, tenantId), eq(schedules.professionalId, professionalId));

// PostgreSQL writes a time with seconds, which the API neither takes nor returns.
const toMinutes = (time: string) => time.slice(0, 5);

@Injectable()
export class WeeklyScheduleService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly agenda: ProfessionalAgenda,
  ) {}

  async get(user: User, professionalId: string) {
    await this.agenda.findReadable(user, professionalId);
    return this.read(user.tenantId, professionalId);
  }

  /** Replaces the whole week. Bookings already made stay as they are. */
  async replace(tenantId: string, professionalId: string, { windows }: ReplaceScheduleDto) {
    await this.agenda.find(tenantId, professionalId);
    await this.db.transaction(async (tx) => {
      // Or two replacements at once could leave the windows of both.
      await lockAgenda(tx, professionalId);
      await tx.delete(schedules).where(own(tenantId, professionalId));
      if (windows.length > 0) {
        await tx.insert(schedules).values(windows.map((window) => ({ ...window, tenantId, professionalId })));
      }
    });
    return this.read(tenantId, professionalId);
  }

  private async read(tenantId: string, professionalId: string) {
    const rows = await this.db
      .select({ weekday: schedules.weekday, startTime: schedules.startTime, endTime: schedules.endTime })
      .from(schedules)
      .where(own(tenantId, professionalId))
      .orderBy(schedules.weekday, schedules.startTime);
    const windows = rows.map(({ weekday, startTime, endTime }) => ({
      weekday,
      startTime: toMinutes(startTime),
      endTime: toMinutes(endTime),
    }));
    return { windows };
  }
}
