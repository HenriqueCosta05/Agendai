import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { professionals, units } from '../../shared/database/schema.js';
import { problem } from '../../shared/errors/problem.js';
import type { User } from '../users/user.js';

/** Whose schedule and time off a request is about, found only inside the caller's tenant. */
@Injectable()
export class ProfessionalAgenda {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async find(tenantId: string, id: string) {
    const [found] = await this.db
      .select({ userId: professionals.userId, timeZone: units.timezone })
      .from(professionals)
      .innerJoin(units, eq(units.id, professionals.unitId))
      .where(and(eq(professionals.tenantId, tenantId), eq(professionals.id, id)));
    if (!found) {
      throw new NotFoundException('Professional not found');
    }
    return found;
  }

  /** An admin reads any agenda of the tenant, a professional only their own. */
  async findReadable(user: User, id: string) {
    const found = await this.find(user.tenantId, id);
    if (user.role !== 'admin' && found.userId !== user.id) {
      throw problem(403, 'FORBIDDEN', 'A professional can only read their own agenda');
    }
    return found;
  }
}
