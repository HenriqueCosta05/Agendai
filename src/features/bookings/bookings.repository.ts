import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { lockAgenda } from '../../shared/database/agenda-lock.js';
import {
  activeBookingStatuses,
  overlapping,
  periodEnd,
  periodStart,
  toRange,
  type TimeSpan,
} from '../../shared/database/ranges.js';
import { bookings, professionals, units } from '../../shared/database/schema.js';
import type { Executor, Transaction } from '../../shared/database/transaction.js';
import type { User } from '../users/user.js';
import type { BookingRecord } from './booking.view.js';

export interface BookingRequest {
  tenantId: string;
  professionalId: string;
  serviceId: string;
  clientId: string;
  startsAt: Date;
  idempotencyKey: string;
}

export type Closure = Pick<typeof bookings.$inferInsert, 'status' | 'absenceAt' | 'absenceRecordedAt'>;

const columns = {
  id: bookings.id,
  professionalId: bookings.professionalId,
  serviceId: bookings.serviceId,
  clientId: bookings.clientId,
  classSessionId: bookings.classSessionId,
  status: bookings.status,
  paymentStatus: bookings.paymentStatus,
  bufferMin: bookings.bufferMin,
  startsAt: periodStart(bookings.period),
  blockedUntil: periodEnd(bookings.period),
  timeZone: units.timezone,
};

/** What the user may see: the whole tenant (admin), their own bookings (client) or their own agenda. */
const visibleTo = (db: Executor, user: User): SQL | undefined => {
  const inTenant = eq(bookings.tenantId, user.tenantId);
  if (user.role === 'admin') {
    return inTenant;
  }
  if (user.role === 'client') {
    return and(inTenant, eq(bookings.clientId, user.id));
  }
  const own = db
    .select({ id: professionals.id })
    .from(professionals)
    .where(and(eq(professionals.tenantId, user.tenantId), eq(professionals.userId, user.id)));
  return and(inTenant, inArray(bookings.professionalId, own));
};

const select = (db: Executor) =>
  db
    .select(columns)
    .from(bookings)
    .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
    .innerJoin(units, eq(units.id, professionals.unitId));

@Injectable()
export class BookingsRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  listVisible(user: User, span: TimeSpan, page: { limit: number; offset: number }): Promise<BookingRecord[]> {
    return select(this.db)
      .where(and(visibleTo(this.db, user), overlapping(bookings.period, span)))
      .orderBy(sql`lower(${bookings.period})`, bookings.id)
      .limit(page.limit)
      .offset(page.offset);
  }

  async findVisible(user: User, id: string): Promise<BookingRecord | undefined> {
    const [record] = await select(this.db).where(and(visibleTo(this.db, user), eq(bookings.id, id)));
    return record;
  }

  async findById(tenantId: string, id: string): Promise<BookingRecord> {
    const [record] = await select(this.db).where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, id)));
    return record;
  }

  /** The booking an earlier attempt of this exact request created, if any. */
  async findReplay(request: BookingRequest): Promise<BookingRecord | undefined> {
    const [record] = await select(this.db).where(
      and(
        eq(bookings.tenantId, request.tenantId),
        eq(bookings.professionalId, request.professionalId),
        eq(bookings.clientId, request.clientId),
        eq(bookings.serviceId, request.serviceId),
        eq(bookings.idempotencyKey, request.idempotencyKey),
        isNull(bookings.classSessionId),
        inArray(bookings.status, [...activeBookingStatuses]),
        sql`lower(${bookings.period}) = ${request.startsAt.toISOString()}::timestamptz`,
      ),
    );
    return record;
  }

  transactionFor<T>(professionalId: string, work: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await lockAgenda(tx, professionalId);
      return work(tx);
    });
  }

  async insert(tx: Transaction, request: BookingRequest, period: TimeSpan, bufferMin: number): Promise<string> {
    const { tenantId, professionalId, serviceId, clientId, idempotencyKey } = request;
    const [row] = await tx
      .insert(bookings)
      .values({
        tenantId,
        professionalId,
        serviceId,
        clientId,
        idempotencyKey,
        period: toRange(period),
        bufferMin,
        status: 'confirmed',
      })
      .returning({ id: bookings.id });
    return row.id;
  }

  /** Reads the booking again inside the transaction and locks its row. */
  async lockForUpdate(tx: Transaction, tenantId: string, id: string): Promise<BookingRecord> {
    const [record] = await select(tx)
      .where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, id)))
      .for('update', { of: bookings });
    return record;
  }

  /** Cancels or records attendance, with the absence it does or does not count as. */
  async close(tx: Transaction, tenantId: string, id: string, changes: Closure) {
    await tx
      .update(bookings)
      .set(changes)
      .where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, id)));
  }

  async move(tx: Transaction, tenantId: string, id: string, period: TimeSpan) {
    await tx
      .update(bookings)
      .set({ period: toRange(period) })
      .where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, id)));
  }
}
