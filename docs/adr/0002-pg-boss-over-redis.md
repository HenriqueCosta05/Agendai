---
description: Why Agendai runs its background jobs on pg-boss inside PostgreSQL instead of adding Redis, and what that choice costs.
---

# ADR 0002: pg-boss instead of Redis for jobs

Status: accepted in Sprint 3.

## Context

Reminders and waitlist offers need a queue with delayed delivery, retries with backoff and a place for jobs that never succeed. The budget is US$ 10 a month, and the volume is that of eight clinics.

## Decision

The queue is [pg-boss](https://github.com/timgit/pg-boss), in a `pgboss` schema of the application's PostgreSQL. The worker runs inside the API process.

- `outbox` holds one job per due event: 1 attempt and 4 retries, with exponential backoff from 60 seconds.
- `outbox.dead` receives a job after the last retry. The worker then marks the event `failed`.
- A job that a dead worker holds expires after 120 seconds and returns to the queue.
- pg-boss creates and migrates its own schema when the worker first starts. The Drizzle migrations do not include it.

pg-boss does not decide when an event is due. The `outbox_events.due_at` column does, read against the injected `Clock`, so tests move time without waiting. Only retry delays and job expiry use the database clock.

## Alternatives

| Alternative | Why it was not chosen |
| --- | --- |
| BullMQ on Redis | A second stateful service to run, secure and pay for, and enqueuing could not share the booking's database transaction. |
| `@nestjs/outbox` with its own relay | It covers outbox, retries and dead letters without a queue library. The Sprint 3 requirements name pg-boss, and delivery times must follow the application clock. Revisit it if the code in `features/outbox` grows. |
| A polling loop over `outbox_events` alone | Retries, backoff, expiry of stuck work and dead letters would all be ours to write and test. |

## Consequences

- Jobs and bookings share one database, so its load and its backups include the queue.
- The database role of the API needs the right to create the `pgboss` schema on first start. A restricted role must have the schema created beforehand.
- The worker polls every 5 seconds and handles one job at a time, up to 100 a pass. Several instances can run: events and jobs are claimed with `SKIP LOCKED`.
- A pass takes events in turns across tenants, at most 20 from one tenant, so a backlog of one does not delay the others. Offer expiry goes first, in the selection and as job priority. The cap holds one tenant to about 4 events a second.
- Delivery is still serial. A slow mail server slows every tenant, and more than 100 tenants with due events share a pass.
- With no instance running, nothing is delivered. Sprint 4 covers scale-to-zero (RNF-30).
- Replace pg-boss with BullMQ only after measuring the queue as a bottleneck.
