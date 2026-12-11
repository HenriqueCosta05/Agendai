import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { findTimeOff, findWindows, localSpan } from '../availability/availability.queries.js';
import { occupancyOf } from './occupancy.calculator.js';
import { findBusy, findOutcomes, findStaff, findUnits } from './occupancy.queries.js';
import type { OccupancyQuery } from './occupancy.schemas.js';

type Unit = Awaited<ReturnType<typeof findUnits>>[number];

interface Request {
  tenantId: string;
  from: string;
  to: string;
}

@Injectable()
export class OccupancyService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async report(tenantId: string, { unitId, from, to }: OccupancyQuery) {
    const [found, staff] = await Promise.all([findUnits(this.db, tenantId, unitId), findStaff(this.db, tenantId)]);
    if (unitId && found.length === 0) {
      throw new NotFoundException('Unit not found');
    }
    const reports = [];
    // One unit at a time, so a tenant with many units does not take the whole pool.
    for (const unit of found) {
      const ids = staff.filter((member) => member.unitId === unit.id).map((member) => member.id);
      reports.push(await this.forUnit({ tenantId, from, to }, unit, ids));
    }
    return { from, to, units: reports };
  }

  private async forUnit({ tenantId, from, to }: Request, unit: Unit, ids: string[]) {
    const own = { tenantId, ids };
    const span = localSpan(from, to, unit.timeZone);
    const [windows, timeOff, busy, outcomes] = await Promise.all([
      findWindows(this.db, own),
      findTimeOff(this.db, own, span),
      findBusy(this.db, own, span),
      findOutcomes(this.db, own, span),
    ]);
    const period = { timeZone: unit.timeZone, from, to, professionalIds: ids, windows, timeOff, busy };
    return { unitId: unit.id, unitName: unit.name, timeZone: unit.timeZone, ...occupancyOf(period, outcomes) };
  }
}
