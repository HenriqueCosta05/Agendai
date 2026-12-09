import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { professionals, schedules, services, tenants, timeOff, units, users } from '../../../src/shared/database/schema.js';

type Role = 'admin' | 'professional' | 'client';

export const addUser = async (db: NodePgDatabase, tenantId: string, role: Role) => {
  const [user] = await db
    .insert(users)
    .values({ tenantId, role, name: role, email: `${randomUUID()}@example.test`, passwordHash: 'unused' })
    .returning({ id: users.id });
  return user.id;
};

// Every day from 09:00 to 12:00, local to the unit.
export const addProfessional = async (db: NodePgDatabase, tenantId: string, unitId: string) => {
  const userId = await addUser(db, tenantId, 'professional');
  const [professional] = await db.insert(professionals).values({ tenantId, userId, unitId }).returning();
  const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    tenantId,
    professionalId: professional.id,
    weekday,
    startTime: '09:00',
    endTime: '12:00',
  }));
  await db.insert(schedules).values(week);
  return { id: professional.id, userId };
};

/** A tenant with one unit, a 50 + 10 minute service, one professional, an admin and two clients. */
export const seedTenant = async (db: NodePgDatabase, timezone = 'Europe/Lisbon') => {
  const [{ id: tenantId }] = await db.insert(tenants).values({ name: 'Studio' }).returning();
  const [{ id: unitId }] = await db.insert(units).values({ tenantId, name: 'Unit', timezone }).returning();
  const [{ id: serviceId }] = await db
    .insert(services)
    .values({ tenantId, name: 'Massage', durationMin: 50, bufferMin: 10 })
    .returning();
  const professional = await addProfessional(db, tenantId, unitId);
  const adminId = await addUser(db, tenantId, 'admin');
  const clientId = await addUser(db, tenantId, 'client');
  const otherClientId = await addUser(db, tenantId, 'client');
  return { tenantId, unitId, serviceId, professional, adminId, clientId, otherClientId };
};

export type Studio = Awaited<ReturnType<typeof seedTenant>>;

export const addTimeOff = (db: NodePgDatabase, studio: Studio, from: string, to: string) =>
  db.insert(timeOff).values({
    tenantId: studio.tenantId,
    professionalId: studio.professional.id,
    period: `[${from},${to})`,
  });

export const bookingFor = (studio: Studio, startsAt: string) => ({
  professionalId: studio.professional.id,
  serviceId: studio.serviceId,
  startsAt,
});
