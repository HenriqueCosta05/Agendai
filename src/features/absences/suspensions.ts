import { Injectable, Module } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gte, isNotNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { bookings } from '../../shared/database/schema.js';
import type { Executor } from '../../shared/database/transaction.js';
import { problem } from '../../shared/errors/problem.js';
import { Clock } from '../../shared/time/clock.js';
import { ABSENCE_WINDOW_MS, SUSPENSION_MS, suspensionEnd, type Absence } from './absence.rules.js';

export interface Client {
  tenantId: string;
  clientId: string;
}

/** Derived from the bookings each time, so correcting an attendance record also corrects the block. */
@Injectable()
export class Suspensions {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly clock: Clock,
  ) {}

  async endFor(client: Client, executor: Executor = this.db): Promise<Date | undefined> {
    const now = this.clock.now();
    // An older absence cannot be part of three that still block.
    const since = new Date(now.getTime() - ABSENCE_WINDOW_MS - SUSPENSION_MS);
    const rows = await executor
      .select({ at: bookings.absenceAt, recordedAt: bookings.absenceRecordedAt })
      .from(bookings)
      .where(
        and(
          eq(bookings.tenantId, client.tenantId),
          eq(bookings.clientId, client.clientId),
          isNotNull(bookings.absenceAt),
          gte(bookings.absenceAt, since),
        ),
      );
    return suspensionEnd(rows as Absence[], now);
  }

  async assertMayBook(client: Client, executor?: Executor) {
    const end = await this.endFor(client, executor);
    if (end) {
      const detail = `New bookings are blocked until ${end.toISOString()}`;
      throw problem(403, 'CLIENT_SUSPENDED', detail, { suspendedUntil: end.toISOString() });
    }
  }
}

@Module({ providers: [Suspensions], exports: [Suspensions] })
export class AbsencesModule {}
