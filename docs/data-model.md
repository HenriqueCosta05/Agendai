---
description: Meaning of each PostgreSQL table in Agendai, the tenant scope rule and the integrity rules the database enforces.
---

# Data model

The schema has fourteen tables. This page explains what each one holds and which rules the database enforces. The [data model reference](generated/data-model.md) lists every column, and it is regenerated from the source.

![Entity-relationship diagram of the fourteen tables, grouped by domain](diagrams/data-model.svg)

[Open the interactive version](diagrams/data-model.html).

## Tables by domain

| Domain | Tables | What they hold |
| --- | --- | --- |
| Tenancy and people | `tenants`, `users` | A clinic, and the people who sign in to it. |
| Scheduling setup | `units`, `services`, `professionals`, `schedules`, `time_off` | Where work happens, what is offered, who offers it, when, and when they are unavailable. |
| Bookings | `bookings`, `professional_occupancy`, `payment_events` | Reservations of a professional for a client over an absolute time range, the time each professional is occupied, and what the payment provider reported. |
| Classes | `class_sessions`, `waitlist_entries` | Sessions with several seats, and the clients waiting for a seat. |
| Platform | `outbox_events`, `refresh_tokens`, `idempotency_keys` | Events waiting to be published, refresh-token state and the outcomes of idempotent requests. |

## Tenant scope

Every business table has a `tenant_id` column that references `tenants.id` with `ON DELETE CASCADE`. Deleting a tenant removes its rows. The `tenants` table has no `tenant_id`. The `refresh_tokens` and `idempotency_keys` tables have none either, because they hold state for libraries. An idempotency key is a digest that includes the tenant and the user. Queries that read business tables must filter by `tenant_id`, and row level security refuses the rows of other tenants even when a query does not. See [ADR 0004](adr/0004-row-level-security.md).

## Times

Two kinds of time appear in the schema:

- `schedules` stores weekday, start time and end time as local times. The design reads them in the timezone that `units.timezone` stores. The database does not enforce that link, so the code that reads schedules must apply it.
- `time_off`, `bookings` and `class_sessions` store a `tstzrange` period. A period is an absolute instant range, so it does not depend on a timezone.

## Integrity rules

The database enforces these rules, so they hold even when the application has a bug.

- `users.email` is unique across all tenants.
- `payment_events.event_id` is unique, so an event is applied once however often it arrives.
- `professionals.user_id` is unique, so one user is at most one professional.
- `services` requires a duration above zero, a buffer of zero or more, and a capacity of at least one.
- `schedules` requires a weekday from 0 to 6, and a start time before the end time.
- `class_sessions` requires a capacity of at least one, and `seats_taken + seats_held` within it. Triggers keep both counters, so no writer can oversell a class.
- A new class names a professional.
- A client holds at most one active seat in a class.
- `waitlist_entries` allows one entry per client and session, and one entry per position within a session.
- Every new booking must name a service, and no booking can lose it. The `bookings_service_required` trigger lets rows older than the column be cancelled, late or not, and refuses any other change to them.
- `bookings`, `class_sessions` and `time_off` reject empty periods.
- No professional can hold two overlapping individual bookings whose status is `pending` or `confirmed`. A second exclusion constraint, on `professional_occupancy`, also keeps classes apart from each other and from bookings. Both live in SQL migrations. Drizzle cannot express it, so it lives in SQL. [ADR 0001](adr/0001-exclusion-constraint.md) records why.

## Deletes

Deletes that would orphan data are refused, and the API answers `409 Conflict`:

- A unit that still has professionals cannot be deleted.
- A service that is used by a booking or a class session cannot be deleted.
- A professional that has bookings or classes cannot be deleted.

Deleting a professional removes its schedules and time-off periods. Deleting a session removes its waitlist entries.

## Booking statuses

The `booking_status` enum has six values: `pending`, `confirmed`, `cancelled`, `late_cancel`, `completed` and `no_show`. The API creates bookings as `confirmed`, cancels them as `cancelled` or `late_cancel`, and records attendance as `completed` or `no_show`. `pending` and `confirmed` count as busy time. `absence_at` is set while a booking counts as an absence.

A booking's `period` covers the service and the buffer that follows it. `buffer_min` copies the buffer at booking time, so a later change to the service does not move existing bookings.

## Where to go next

- For the columns, keys and constraints of each table, read the [data model reference](generated/data-model.md).
- For how the tenant reaches each query, read [Architecture](architecture.md).
- For the migration files and how to apply them, read [Operations](operations.md).
