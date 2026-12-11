import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { activeBookingStatuses } from '../../shared/database/ranges.js';
import { bookings, users } from '../../shared/database/schema.js';
import type { Executor } from '../../shared/database/transaction.js';
import { problem } from '../../shared/errors/problem.js';
import { Suspensions } from '../absences/suspensions.js';

export interface Seat {
  tenantId: string;
  sessionId: string;
  clientId: string;
}

/** The checks on the person who takes a seat or a place in line. */
@Injectable()
export class ClassClients {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly suspensions: Suspensions,
  ) {}

  async assertMayBook({ tenantId, clientId }: Seat) {
    const [client] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.tenantId, tenantId), eq(users.id, clientId), eq(users.role, 'client')));
    if (!client) {
      throw new NotFoundException('Client not found');
    }
    await this.suspensions.assertMayBook({ tenantId, clientId });
  }

  /** The client's active booking in the class, if any. */
  async seatOf({ tenantId, sessionId, clientId }: Seat, executor: Executor = this.db) {
    const [booking] = await executor
      .select({ id: bookings.id, idempotencyKey: bookings.idempotencyKey })
      .from(bookings)
      .where(
        and(
          eq(bookings.tenantId, tenantId),
          eq(bookings.classSessionId, sessionId),
          eq(bookings.clientId, clientId),
          inArray(bookings.status, [...activeBookingStatuses]),
        ),
      );
    return booking;
  }

  async assertNotSeated(seat: Seat, executor: Executor) {
    if (await this.seatOf(seat, executor)) {
      throw problem(409, 'ALREADY_ENROLLED', 'The client already has a seat in this class');
    }
  }
}
