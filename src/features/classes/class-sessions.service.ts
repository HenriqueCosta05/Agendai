import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gt } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { lockAgenda } from '../../shared/database/agenda-lock.js';
import { isExclusionViolation } from '../../shared/database/pg-errors.js';
import { toRange, type TimeSpan } from '../../shared/database/ranges.js';
import { classSessions, professionals, services } from '../../shared/database/schema.js';
import type { Transaction } from '../../shared/database/transaction.js';
import { problem } from '../../shared/errors/problem.js';
import { Clock } from '../../shared/time/clock.js';
import { findTimeOff } from '../availability/availability.queries.js';
import type { CreateClassSessionDto } from './class-sessions.schemas.js';
import { ClassSessionsRepository } from './class-sessions.repository.js';
import { toClassSessionView } from './class-views.js';

@Injectable()
export class ClassSessionsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly repository: ClassSessionsRepository,
    private readonly clock: Clock,
  ) {}

  async list(tenantId: string, span: TimeSpan, page: { limit: number; offset: number }) {
    const sessions = await this.repository.list(tenantId, span, page);
    return sessions.map(toClassSessionView);
  }

  async create(tenantId: string, input: CreateClassSessionDto) {
    await this.assertProfessional(tenantId, input.professionalId);
    const { durationMin, bufferMin, capacity } = await this.groupService(tenantId, input.serviceId);
    const start = new Date(input.startsAt);
    if (start <= this.clock.now()) {
      throw problem(422, 'OUTSIDE_BOOKING_WINDOW', 'A class must start in the future');
    }
    const end = new Date(start.getTime() + (durationMin + bufferMin) * 60_000);
    const values = { ...input, tenantId, period: toRange({ start, end }), bufferMin, capacity };
    const id = await this.insert(values, { start, end }).catch((error: unknown) => {
      if (isExclusionViolation(error)) {
        throw problem(409, 'SLOT_TAKEN', 'The professional already has a booking at that time');
      }
      throw error;
    });
    return toClassSessionView(await this.repository.get(tenantId, id));
  }

  private insert(values: typeof classSessions.$inferInsert & { professionalId: string }, span: TimeSpan) {
    return this.db.transaction(async (tx) => {
      await this.assertAvailable(tx, { tenantId: values.tenantId, ids: [values.professionalId] }, span);
      const [row] = await tx.insert(classSessions).values(values).returning({ id: classSessions.id });
      return row.id;
    });
  }

  private async assertProfessional(tenantId: string, id: string) {
    const [found] = await this.db
      .select({ id: professionals.id })
      .from(professionals)
      .where(and(eq(professionals.tenantId, tenantId), eq(professionals.id, id)));
    if (!found) {
      throw new NotFoundException('Professional not found');
    }
  }

  private async groupService(tenantId: string, id: string) {
    const [service] = await this.db
      .select()
      .from(services)
      .where(and(eq(services.tenantId, tenantId), eq(services.id, id), gt(services.capacity, 1)));
    if (!service) {
      throw new NotFoundException('Group service not found');
    }
    return service;
  }

  private async assertAvailable(tx: Transaction, own: { tenantId: string; ids: string[] }, span: TimeSpan) {
    await lockAgenda(tx, own.ids[0]);
    if ((await findTimeOff(tx, own, span)).length > 0) {
      throw problem(422, 'OUTSIDE_SCHEDULE', 'The professional is on time off then');
    }
  }
}
