---
description: Architecture of the Agendai API, covering the Docker containers, the feature-based module layout, tenancy and the role rules.
---

# Architecture

The Agendai API is a NestJS application in front of PostgreSQL. The code is organized by feature, and every business row belongs to one tenant. This page explains how the pieces fit. The [data model](data-model.md) and [authentication](authentication.md) pages cover the details of those two areas.

## Containers

Docker Compose starts five services, counting Mailpit, which catches e-mail locally. The database comes up first. The `migrate` service then applies the migrations and exits, and the API starts only after that succeeds. Prometheus scrapes the API's metrics endpoint.

![System architecture: the API, the migrate job, PostgreSQL and Prometheus inside the Compose network, and NestJS Observe outside it](diagrams/system-architecture.svg)

[Open the interactive version](diagrams/system-architecture.html).

The API sends traces, logs and metrics to NestJS Observe only when `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` are set. Without them it runs normally and sends nothing. See [Observability](observability.md).

## Module layout

Each business capability lives in its own folder under `src/features/`. Code that several features share lives in `src/shared/`.

![Module map of the src folder: app.module.ts wires the features, and shared holds the code that features have in common](diagrams/module-map.svg)

Each feature folder holds its controller, services, schemas and module. These rules keep the features independent:

- A feature imports another feature only through its module or its exported classes, never through its internal files.
- `auth` imports `users`. `users` imports only the `AccessPolicy` class from `auth`. The dependency runs in one direction.
- `bookings` reuses the availability queries and the schedule grid, so a bookable time is exactly a listed time.
- The database schema stays in one file, `src/shared/database/schema.ts`, because Drizzle needs a single schema to generate migrations.

## Request flow

A request that writes data passes through three steps: the bearer token resolves the user, the access policy checks the user's role, and the service writes the row with the caller's tenant.

![Sequence for POST /units: the JWT provider loads the user, then the service inserts the unit with the caller's tenant](diagrams/create-unit-request.svg)

[Open the interactive version](diagrams/create-unit-request.html).

## Booking a time

`POST /bookings` passes the idempotency interceptor, then validates the references, the booking window and the schedule grid. The insert runs in a transaction, and the [exclusion constraint](adr/0001-exclusion-constraint.md) decides between concurrent requests. Queries inside a transaction must use that transaction: a query on the pool could wait for a connection that the waiting transactions hold.

## Background work

A request never sends mail. It writes events to `outbox_events` in its own transaction, and the worker in `features/outbox` delivers them through pg-boss. Features register a handler for each event type in `shared/outbox`. Notifications leave through the `NotificationChannel` interface, so replacing a channel changes only `notifications.module.ts`. See [ADR 0002](adr/0002-pg-boss-over-redis.md) and [ADR 0003](adr/0003-transactional-outbox.md).

Every rule that depends on time reads the injected `Clock`, and lint refuses `new Date()` and `Date.now()` elsewhere. Three things still run on other clocks: idempotency records on the database clock, token lifetimes and rate limits in their libraries, and queue retry delays in pg-boss.

Changes to the seats or the waitlist of a class lock the `class_sessions` row first.

## Tenancy

The database uses one shared schema. Every business table has a `tenant_id` column. The access token identifies a user, and that user's `tenantId` scopes every query in the services. A signed-in request cannot name a tenant. A body field called `tenantId` is ignored. The payment webhook is the exception: its tenant comes from the signed body, because the provider has no account.

PostgreSQL enforces the same boundary with row level security. The API and the worker connect as two restricted roles, and each transaction sets `app.tenant_id`. A query that forgets its filter returns only the rows of that tenant, and no rows at all without one. [ADR 0004](adr/0004-row-level-security.md) describes the roles and the two narrow reads that happen before a tenant is known.

Services check cross-references before they write. For example, creating a professional verifies that the unit and the user both belong to the caller's tenant. The `tenants` table itself has no `tenant_id`, and neither does `refresh_tokens`, which holds state for the authentication library.

`users.email` is unique across all tenants. One email address therefore maps to one user, in one tenant. Sign-up returns `409 Conflict` for an address that is already registered anywhere.

## Roles and authorization

There are three roles. Every route is protected by `@Can()` or `@Public()`. A route with neither is denied.

| Role | Read units, services and professionals | Create, update and delete them | Create members |
| --- | --- | --- | --- |
| `admin` | Yes | Yes | Yes |
| `professional` | Yes | No | No |
| `client` | Yes | No | No |

Schedules and time off are written by admins. An admin reads any of them, and a professional only their own.

Bookings have their own rules: admins and clients create, reschedule and cancel them, the professional of a booking records attendance, and each role reads a different set. See [Bookings](api.md#bookings).

The rules live in `AccessPolicy` (`src/features/auth/access.policy.ts`). A signed-in user who lacks the role receives `403 Forbidden`. A request without a valid token receives `401 Unauthorized`.

## Current scope

The API covers sign-up and sign-in, members, the CRUD endpoints for units, services and professionals, weekly schedules and time off, availability, bookings, cancellation, attendance, group classes with waitlists and e-mail reminders. The [API](api.md) page lists what is available today.
