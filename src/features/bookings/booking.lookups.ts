import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { professionals, units, users } from '../../shared/database/schema.js';
import { findIndividualServices } from '../availability/availability.queries.js';

const required = <T>(row: T | undefined, what: string): T => {
  if (!row) {
    throw new NotFoundException(`${what} not found`);
  }
  return row;
};

/** What a booking refers to, each found only inside the caller's tenant. */
@Injectable()
export class BookingLookups {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async professional(tenantId: string, id: string) {
    const [row] = await this.db
      .select({ timeZone: units.timezone })
      .from(professionals)
      .innerJoin(units, eq(units.id, professionals.unitId))
      .where(and(eq(professionals.tenantId, tenantId), eq(professionals.id, id)));
    return required(row, 'Professional');
  }

  async service(tenantId: string, id: string) {
    const [row] = await findIndividualServices(this.db, tenantId, id);
    return required(row, 'Service');
  }

  async client(tenantId: string, id: string) {
    const [row] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.tenantId, tenantId), eq(users.id, id), eq(users.role, 'client')));
    return required(row, 'Client');
  }
}
