import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { units } from '../../shared/database/schema.js';
import { Clock } from '../../shared/time/clock.js';
import { withSpan } from '../../shared/tracing/span.js';
import { calculateAvailability, type BusyPeriod, type WeeklyWindow } from './availability.calculator.js';
import { toAvailabilityView, type AvailabilityView } from './availability.presenter.js';
import {
  findActiveBookings,
  findIndividualServices,
  findProfessionalIds,
  findTimeOff,
  findWindows,
  localSpan,
  type Professionals,
} from './availability.queries.js';
import type { AvailabilityQuery } from './availability.schemas.js';

@Injectable()
export class AvailabilityService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly clock: Clock,
  ) {}

  forUnit(tenantId: string, unitId: string, query: AvailabilityQuery): Promise<AvailabilityView[]> {
    const attributes = { tenant_id: tenantId, unit_id: unitId };
    return withSpan('availability.calculate', attributes, () => this.calculate(tenantId, unitId, query));
  }

  private async calculate(tenantId: string, unitId: string, { from, to, serviceId }: AvailabilityQuery) {
    const { timeZone } = await this.findUnit(tenantId, unitId);
    const [services, ids] = await Promise.all([
      this.findServices(tenantId, serviceId),
      findProfessionalIds(this.db, tenantId, unitId),
    ]);
    const times = await this.loadTimes({ tenantId, ids }, localSpan(from, to, timeZone));
    const availability = calculateAvailability({ timeZone, from, to, services, ...times });
    return toAvailabilityView(availability, { timeZone, now: this.clock.now() });
  }

  private async findUnit(tenantId: string, unitId: string) {
    const [unit] = await this.db
      .select({ timeZone: units.timezone })
      .from(units)
      .where(and(eq(units.tenantId, tenantId), eq(units.id, unitId)));
    if (!unit) {
      throw new NotFoundException('Unit not found');
    }
    return unit;
  }

  private async findServices(tenantId: string, serviceId?: string) {
    const found = await findIndividualServices(this.db, tenantId, serviceId);
    if (serviceId && found.length === 0) {
      throw new NotFoundException('Service not found');
    }
    return found;
  }

  private async loadTimes(own: Professionals, span: ReturnType<typeof localSpan>) {
    if (own.ids.length === 0) {
      return { windows: [] as WeeklyWindow[], busy: [] as BusyPeriod[] };
    }
    const [windows, timeOff, booked] = await Promise.all([
      findWindows(this.db, own),
      findTimeOff(this.db, own, span),
      findActiveBookings(this.db, own, span),
    ]);
    return { windows, busy: [...timeOff, ...booked] };
  }
}
