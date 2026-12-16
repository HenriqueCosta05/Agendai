import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { runInScope } from '../../shared/database/db-scope.js';
import { tenants, users } from '../../shared/database/schema.js';
import type { Role, User } from './user.js';

const columns = { id: users.id, tenantId: users.tenantId, name: users.name, email: users.email, role: users.role };

const normalize = (email: string) => email.trim().normalize('NFC').toLowerCase();

export type NewMember = { name: string; email: string; passwordHash: string; role: Role };

@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  // The tenant's id is chosen here, so that row level security has it before the first row exists.
  async createWithTenant(tenantName: string, admin: Omit<NewMember, 'role'>): Promise<User | null> {
    const tenantId = randomUUID();
    const email = normalize(admin.email);
    return runInScope({ tenantId, loginEmail: email }, () =>
      this.db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
        if (existing) {
          return null;
        }
        await tx.insert(tenants).values({ id: tenantId, name: tenantName });
        const values = { ...admin, email, tenantId, role: 'admin' as const };
        const [user] = await tx.insert(users).values(values).returning(columns);
        return user ?? null;
      }),
    );
  }

  async createInTenant(tenantId: string, member: NewMember): Promise<User | null> {
    const [user] = await this.db
      .insert(users)
      .values({ ...member, email: normalize(member.email), tenantId })
      .onConflictDoNothing({ target: users.email })
      .returning(columns);
    return user ?? null;
  }

  // Before the tenant is known: row level security shows this one row.
  async findById(id: string): Promise<User | null> {
    const [user] = await runInScope({ userId: id }, () => this.db.select(columns).from(users).where(eq(users.id, id)));
    return user ?? null;
  }

  async findCredentials(email: string): Promise<{ user: User; passwordHash: string } | null> {
    const loginEmail = normalize(email);
    const [row] = await runInScope({ loginEmail }, () =>
      this.db.select().from(users).where(eq(users.email, loginEmail)),
    );
    if (!row) {
      return null;
    }
    const { id, tenantId, name, role } = row;
    return { user: { id, tenantId, name, email: row.email, role }, passwordHash: row.passwordHash };
  }

  async updatePasswordHash({ id, tenantId }: User, passwordHash: string): Promise<void> {
    const own = and(eq(users.tenantId, tenantId), eq(users.id, id));
    await runInScope({ tenantId }, () => this.db.update(users).set({ passwordHash }).where(own));
  }
}
