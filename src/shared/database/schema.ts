import { check, index, integer, pgEnum, pgTable, smallint, text, time, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { at, tenantId, tstzrange } from './columns.js';

export { tenants, tstzrange } from './columns.js';
export * from './infrastructure-schema.js';

export const userRole = pgEnum('user_role', ['admin', 'professional', 'client']);
export const bookingStatus = pgEnum('booking_status', [
  'pending',
  'confirmed',
  'cancelled',
  'completed',
  'no_show',
  'late_cancel',
]);
export const waitlistStatus = pgEnum('waitlist_status', ['waiting', 'offered', 'accepted', 'expired']);
export const paymentStatus = pgEnum('payment_status', ['paid', 'failed']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    role: userRole('role').notNull().default('client'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [index('users_tenant_id_idx').on(table.tenantId), unique('users_id_tenant_uq').on(table.id, table.tenantId)],
);

export const units = pgTable(
  'units',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    timezone: text('timezone').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [index('units_tenant_id_idx').on(table.tenantId), unique('units_id_tenant_uq').on(table.id, table.tenantId)],
);

export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    durationMin: integer('duration_min').notNull(),
    bufferMin: integer('buffer_min').notNull().default(0),
    capacity: integer('capacity').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('services_tenant_id_idx').on(table.tenantId),
    unique('services_id_tenant_uq').on(table.id, table.tenantId),
    check('services_duration_positive', sql`${table.durationMin} > 0`),
    check('services_buffer_non_negative', sql`${table.bufferMin} >= 0`),
    check('services_capacity_positive', sql`${table.capacity} >= 1`),
  ],
);

export const professionals = pgTable(
  'professionals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'restrict' }),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('professionals_tenant_id_idx').on(table.tenantId),
    index('professionals_unit_id_idx').on(table.unitId),
    unique('professionals_id_tenant_uq').on(table.id, table.tenantId),
  ],
);

export const schedules = pgTable(
  'schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    professionalId: uuid('professional_id')
      .notNull()
      .references(() => professionals.id, { onDelete: 'cascade' }),
    weekday: smallint('weekday').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
  },
  (table) => [
    index('schedules_tenant_id_idx').on(table.tenantId),
    index('schedules_professional_id_idx').on(table.professionalId),
    check('schedules_weekday_range', sql`${table.weekday} BETWEEN 0 AND 6`),
    check('schedules_time_order', sql`${table.startTime} < ${table.endTime}`),
  ],
);

export const timeOff = pgTable(
  'time_off',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    professionalId: uuid('professional_id')
      .notNull()
      .references(() => professionals.id, { onDelete: 'cascade' }),
    period: tstzrange('period').notNull(),
  },
  (table) => [
    index('time_off_tenant_id_idx').on(table.tenantId),
    index('time_off_professional_id_idx').on(table.professionalId),
    // GiST over uuid and a range needs the btree_gist extension, created by the booking constraints migration.
    index('time_off_professional_period_idx').using('gist', table.professionalId, table.period),
  ],
);

export const classSessions = pgTable(
  'class_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict' }),
    // Nullable for rows older than this column; a NOT VALID check written in SQL requires it from then on.
    professionalId: uuid('professional_id').references(() => professionals.id, { onDelete: 'restrict' }),
    /** The service plus the buffer that follows it, as for a booking. */
    period: tstzrange('period').notNull(),
    bufferMin: integer('buffer_min').notNull().default(0),
    capacity: integer('capacity').notNull(),
    /** Kept by triggers: seats booked, and seats held for a waitlist offer. */
    seatsTaken: integer('seats_taken').notNull().default(0),
    seatsHeld: integer('seats_held').notNull().default(0),
  },
  (table) => [
    index('class_sessions_tenant_id_idx').on(table.tenantId),
    index('class_sessions_tenant_period_idx').using('gist', table.tenantId, table.period),
    check('class_sessions_capacity_positive', sql`${table.capacity} >= 1`),
    check(
      'class_sessions_seats_within_capacity',
      sql`${table.seatsTaken} >= 0 AND ${table.seatsHeld} >= 0 AND ${table.seatsTaken} + ${table.seatsHeld} <= ${table.capacity}`,
    ),
  ],
);

// What occupies a professional: individual bookings and class sessions, written only by triggers.
export const professionalOccupancy = pgTable('professional_occupancy', {
  sourceId: uuid('source_id').primaryKey(),
  tenantId: tenantId(),
  professionalId: uuid('professional_id').notNull(),
  period: tstzrange('period').notNull(),
});

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    professionalId: uuid('professional_id')
      .notNull()
      .references(() => professionals.id, { onDelete: 'restrict' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    // Nullable for rows older than this column; a trigger written in SQL requires it on every new booking.
    serviceId: uuid('service_id').references(() => services.id, { onDelete: 'restrict' }),
    /** Set on a seat of a group class. Seats of one class overlap by design. */
    classSessionId: uuid('class_session_id').references(() => classSessions.id, { onDelete: 'restrict' }),
    /** The service plus the buffer that follows it. The buffer is copied from the service when booked. */
    period: tstzrange('period').notNull(),
    bufferMin: integer('buffer_min').notNull().default(0),
    status: bookingStatus('status').notNull().default('pending'),
    idempotencyKey: text('idempotency_key').notNull(),
    /** Set while the booking counts as an absence: when the client was absent, and when that was recorded. */
    absenceAt: at('absence_at'),
    absenceRecordedAt: at('absence_recorded_at'),
    /** What the payment provider last reported. Null until it reports something. */
    paymentStatus: paymentStatus('payment_status'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('bookings_class_seat_uq')
      .on(table.classSessionId, table.clientId)
      .where(sql`${table.status} IN ('pending', 'confirmed')`),
    index('bookings_absences_idx')
      .on(table.tenantId, table.clientId, table.absenceAt)
      .where(sql`${table.absenceAt} IS NOT NULL`),
    index('bookings_professional_id_idx').on(table.professionalId),
    index('bookings_client_id_idx').on(table.clientId),
    // Serves the tenant's listing by period. Without it no index of this table starts with tenant_id.
    index('bookings_tenant_period_idx').using('gist', table.tenantId, table.period),
    check('bookings_buffer_non_negative', sql`${table.bufferMin} >= 0`),
  ],
);

// One row per event of the payment provider: its id is the primary key, which is what makes a repeat harmless.
export const paymentEvents = pgTable(
  'payment_events',
  {
    eventId: text('event_id').primaryKey(),
    tenantId: tenantId(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    amountCents: integer('amount_cents').notNull(),
    receivedAt: at('received_at').notNull(),
  },
  (table) => [
    index('payment_events_booking_idx').on(table.tenantId, table.bookingId),
    check('payment_events_amount_non_negative', sql`${table.amountCents} >= 0`),
  ],
);

export const waitlistEntries = pgTable(
  'waitlist_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    status: waitlistStatus('status').notNull().default('waiting'),
    offeredAt: at('offered_at'),
    expiresAt: at('expires_at'),
  },
  (table) => [
    index('waitlist_entries_tenant_id_idx').on(table.tenantId),
    unique('waitlist_session_client_uq').on(table.sessionId, table.clientId),
    unique('waitlist_session_position_uq').on(table.sessionId, table.position),
  ],
);
