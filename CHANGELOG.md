# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Schedules and time off

#### Added

- `GET` and `PUT /professionals/:id/schedule`, and `GET`, `POST` and `DELETE /professionals/:id/time-off`.

#### Fixed

- `POST /bookings` checks time off again inside its transaction, so a booking cannot land in time off added while it was being made.

### Sprint 4: production

#### Changed

- **Breaking for existing setups:** the API and the worker connect with two restricted database logins (`DATABASE_URL`, `WORKER_DATABASE_URL`), and migrations run as the owner (`MIGRATION_DATABASE_URL`) with `node dist/migrate.js`. Row level security is forced on every tenant table. In production the API refuses to start with any other kind of login. A `.env` from before needs the new variables from `.env.example`.
- **Behavior change:** `GET /metrics` needs `METRICS_TOKEN`, and without it does not exist in production.
- **Behavior change:** at most `MAIL_LIMIT_GLOBAL_PER_DAY` notifications (100) leave in 24 hours across all tenants.
- Booking responses carry `paymentStatus`.

#### Added

- `GET /health`, `GET /ready` and `POST /internal/outbox/drain` for a scheduler.
- `POST /webhooks/payments`, signed and idempotent, and `GET /metrics/occupancy`.
- A rate limit per tenant.
- A server span per request, one trace from request to delivery, OTLP metrics and Sentry.
- A gitleaks job, a deploy job that stays skipped until configured, scripts in `infra/`, the runbook and ADR 0004.

### Changed

- **Behavior change:** a client can reschedule only 12 hours or more before the current start, instead of 1 hour. Later, `PATCH /bookings/:id/reschedule` answers `409 BOOKING_NOT_RESCHEDULABLE`. Admins have no limit. This stops a late booking from being moved away and then cancelled free.
- Availability and booking conflicts now include group classes. Booking responses carry `classSessionId`.
- In production the API needs `SMTP_URL` while the outbox worker is enabled.
- The database role needs to create the `pgboss` schema on the first start.

### Added

- `POST /bookings/:id/cancel` and `PATCH /bookings/:id/attendance`. A late cancellation becomes `late_cancel`, and 3 absences in 30 days block the client for 7 days.
- Group classes: `POST` and `GET /class-sessions`, seats, and a waitlist with 30 minute offers.
- E-mail reminders 24 and 2 hours before a booking, from a transactional outbox delivered by pg-boss, with 5 attempts and a dead letter.
- Queue metrics at `GET /metrics`, and Mailpit in Docker Compose.
- ADRs 0002 and 0003, and the Sprint 3 requirements.
- `POST /bookings` books a professional for a service. The `Idempotency-Key` header (UUID) is required, and the first outcome is replayed for 24 hours.
- `PATCH /bookings/:id/reschedule` moves a booking in one transaction, keeping its length.
- `GET /bookings` and `GET /bookings/:id`: admins see the tenant, clients their own bookings, professionals their own agenda.
- Booking window: from 1 hour to 60 days ahead.
- `GET /units/:id/availability` accepts a `serviceId` filter.
- OpenAPI description at `/docs`, with success and error examples for the booking and availability endpoints.
- OpenTelemetry spans for availability and bookings, exported when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, and an `x-request-id` header on every response.
- Integration tests against PostgreSQL (`npm run test:integration`) and a GitHub Actions workflow.
- ADR 0001 on preventing double bookings with an exclusion constraint.
- Rate limit per IP and route, 300 requests a minute and 20 under `/auth`, with `429` and `Retry-After`. Counted in memory, so per instance.
- `limit` and `offset` on `GET /bookings`.
- The Sprint 2 requirements in `docs/sprint-2-requirements.md`.
- Project foundation: NestJS 12, PostgreSQL 17 and Docker Compose.
- Multi-tenant data model: tenants, users, units, services, professionals, schedules, time off, bookings, class sessions, waitlist entries and outbox events.
- `tenant_id` on `schedules`, `time_off` and `waitlist_entries`, so every business table is tenant-scoped. The migration backfills existing rows from their parent.
- Booking constraints in SQL: a professional cannot hold two overlapping active bookings, and ranges cannot be empty.
- Authentication with JWT access tokens and rotating refresh tokens stored in PostgreSQL.
- Role-based authorization (`admin`, `professional`, `client`): everyone signed in can read, only admins can write.
- `POST /auth/sign-up` creates a tenant and its first admin. `POST /members` lets an admin add users.
- CRUD endpoints for units, services and professionals, scoped to the caller's tenant.
- `GET /units/:id/availability` returns the free slots of each individual service for a date range, from weekly schedules, time off and active bookings, with the service duration plus buffer.
- Prometheus metrics at `GET /metrics`: HTTP request count and duration by method, route and status, plus Node.js process metrics.
- Prometheus service in Docker Compose, scraping the API every 15 seconds.
- NestJS Observe SDK (`@nestjs/observe`) registered in `AppModule` and passed to `NestFactory.create`. Keys come from `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET`.
- Drizzle migrations, run by a one-shot `migrate` service in Compose.
- Git pre-commit hook (`.githooks/pre-commit`) that regenerates the documentation, runs the quality gate and stages the generated docs, installed by `npm install`.
- Documentation set in `docs/`: architecture, data model, authentication, API, operations, observability and development guides, plus generated endpoint, configuration and data-model references.
- Archify diagrams in `docs/diagrams/`: system architecture, create-unit request, data model and module map, rendered to HTML and SVG by `npm run docs`.
- `scripts/docs/check.mjs` (`npm run docs:check`), part of the gate, checks the Markdown pages for AI readability and common AI-writing tells.

### Changed

- **Breaking:** every error now uses `application/problem+json` (RFC 9457) with a stable `code`, replacing the `message`, `error` and `statusCode` body.
- **Breaking:** availability times carry the unit's offset instead of UTC (`Z`), and times outside the booking window are no longer listed.
- Bookings record their service and a copy of its buffer. The unique key on `(tenant_id, idempotency_key)` was replaced by the `idempotency_keys` table.
- A service used by a booking can no longer be deleted.
- Dates and instants outside the years 1900 to 2999 are refused with 400.
- `/docs` and `/docs-json` are served in production only with `API_DOCS=true`.
- `npm run gate` prints short output and also runs the static review.
- Clients must adapt to the two breaking changes above: see [Moving a client to the new contract](docs/api.md#moving-a-client-to-the-new-contract).

### Fixed

- `GET /units/:id/availability` with `from=9999-12-31` no longer loops until the process runs out of memory.
- A local time skipped or repeated by a daylight saving change now resolves the same way in every timezone.
- Booking ids sent in upper case are accepted as the same ids.
- Bookings are indexed by tenant and period.
- Bookings older than `service_id` can be cancelled.

