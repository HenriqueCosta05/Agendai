import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { classSessions, services, waitlistEntries } from '../../../src/shared/database/schema.js';
import type { Api, Caller } from './api.js';
import { addUser, type Studio } from './fixtures.js';

export const addGroupService = async (api: Api, studio: Studio, capacity: number) => {
  const [{ id }] = await api.db
    .insert(services)
    .values({ tenantId: studio.tenantId, name: 'Pilates', durationMin: 50, bufferMin: 10, capacity })
    .returning({ id: services.id });
  return id;
};

export const addClients = (api: Api, studio: Studio, howMany: number) =>
  Promise.all(
    Array.from({ length: howMany }, async () => {
      const id = await addUser(api.db, studio.tenantId, 'client');
      return { id, caller: await api.as(id) };
    }),
  );

/** A class of its own, so tests do not share seats or queues. */
export const scheduleClass = async (api: Api, studio: Studio, startsAt: string, capacity: number) => {
  const admin = await api.as(studio.adminId);
  const serviceId = await addGroupService(api, studio, capacity);
  const { body } = await admin
    .post('/class-sessions', { professionalId: studio.professional.id, serviceId, startsAt }, randomUUID())
    .expect(201);
  return body.id as string;
};

export const takeSeat = (caller: Caller, sessionId: string, key: string = randomUUID()) =>
  caller.post(`/class-sessions/${sessionId}/bookings`, {}, key);

export const joinQueue = (caller: Caller, sessionId: string) => caller.post(`/class-sessions/${sessionId}/waitlist`);

export const accept = (caller: Caller, sessionId: string) => caller.post(`/class-sessions/${sessionId}/waitlist/accept`);

export const seatsOf = async (api: Api, sessionId: string) => {
  const [session] = await api.db.select().from(classSessions).where(eq(classSessions.id, sessionId));
  return { taken: session.seatsTaken, held: session.seatsHeld };
};

export const queueStatus = async (api: Api, sessionId: string, clientId: string) => {
  const [entry] = await api.db
    .select({ status: waitlistEntries.status })
    .from(waitlistEntries)
    .where(and(eq(waitlistEntries.sessionId, sessionId), eq(waitlistEntries.clientId, clientId)));
  return entry?.status;
};
