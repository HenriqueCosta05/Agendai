import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { overlapping, periodEnd, periodStart, type TimeSpan } from '../../shared/database/ranges.js';
import { classSessions, professionals, units } from '../../shared/database/schema.js';
import type { Executor, Transaction } from '../../shared/database/transaction.js';

const columns = {
  id: classSessions.id,
  tenantId: classSessions.tenantId,
  serviceId: classSessions.serviceId,
  professionalId: professionals.id,
  startsAt: periodStart(classSessions.period),
  blockedUntil: periodEnd(classSessions.period),
  bufferMin: classSessions.bufferMin,
  capacity: classSessions.capacity,
  seatsTaken: classSessions.seatsTaken,
  seatsHeld: classSessions.seatsHeld,
  timeZone: units.timezone,
};

const select = (db: Executor) =>
  db
    .select(columns)
    .from(classSessions)
    .innerJoin(professionals, eq(professionals.id, classSessions.professionalId))
    .innerJoin(units, eq(units.id, professionals.unitId));

export type ClassSession = Awaited<ReturnType<typeof select>>[number];

export const freeSeats = ({ capacity, seatsTaken, seatsHeld }: ClassSession) => capacity - seatsTaken - seatsHeld;

const inTenant = (tenantId: string, id: string) => and(eq(classSessions.tenantId, tenantId), eq(classSessions.id, id));

const required = (session: ClassSession | undefined): ClassSession => {
  if (!session) {
    throw new NotFoundException('Class session not found');
  }
  return session;
};

@Injectable()
export class ClassSessionsRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async get(tenantId: string, id: string): Promise<ClassSession> {
    const [session] = await select(this.db).where(inTenant(tenantId, id));
    return required(session);
  }

  /** Locks the row. Every change to the seats or the queue of a class goes through this lock. */
  async lock(tx: Transaction, tenantId: string, id: string): Promise<ClassSession> {
    const [session] = await select(tx).where(inTenant(tenantId, id)).for('update', { of: classSessions });
    return required(session);
  }

  list(tenantId: string, span: TimeSpan, page: { limit: number; offset: number }) {
    return select(this.db)
      .where(and(eq(classSessions.tenantId, tenantId), overlapping(classSessions.period, span)))
      .orderBy(sql`lower(${classSessions.period})`, classSessions.id)
      .limit(page.limit)
      .offset(page.offset);
  }
}
