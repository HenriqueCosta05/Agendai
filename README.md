<h1 align="center">Agendai</h1>
<h3 align="center">Multi-tenant scheduling API for clinics</h3>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Node.js-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/NestJS-E0234E?style=for-the-badge&logo=nestjs&logoColor=white" alt="NestJS" />
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Drizzle-C5F74F?style=for-the-badge&logo=drizzle&logoColor=black" alt="Drizzle" />
  <img src="https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/Prometheus-E6522C?style=for-the-badge&logo=prometheus&logoColor=white" alt="Prometheus" />
  <img src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest" />
  <img src="https://img.shields.io/badge/GitHub_Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" alt="GitHub Actions" />
</p>

Multi-tenant scheduling API for clinics. Built with NestJS 12, PostgreSQL and Docker Compose, with Prometheus metrics.

Each clinic is a tenant. Every row carries a `tenant_id`, every query is scoped to the tenant in the caller's access token, and PostgreSQL row level security enforces the same boundary.

## Booking flow

The booking and its reminders commit in one transaction. The database decides between concurrent requests, and mail is sent outside the request.

![Sequence: POST /bookings writes the booking and its outbox events in one transaction; a worker later sends the reminder](.github/assets/booking-flow.svg)

## Status

Implemented:

- Auth with roles (`admin`, `professional`, `client`): sign-up, sign-in, refresh tokens, member creation
- CRUDs for units, services and professionals
- Weekly schedules and time off for each professional
- Availability, and bookings with rescheduling and idempotent creation
- Cancellation with a 12 hour policy, attendance, and a 7 day block after 3 absences
- Group classes with capacity enforced by the database, and a waitlist with 30 minute offers
- E-mail reminders 24 and 2 hours before, through a transactional outbox and pg-boss (WhatsApp is a mock)
- OpenAPI at `/docs` (in production with `API_DOCS=true`), problem+json errors, rate limits per IP and per tenant
- Row level security with separate database roles for the API and the worker
- Occupancy and absence rate per unit, and a signed webhook for a simulated payment provider
- Health and readiness checks, traces and metrics over OTLP, Sentry, and Prometheus metrics at `GET /metrics`

Prepared but not deployed: Cloud Run, Secret Manager, Cloud Scheduler, Grafana, Sentry and the budget alert. There is no public URL yet. The [runbook](docs/runbook.md) has the steps.

Not implemented yet: the WhatsApp and Google Calendar integrations (see [docs/architecture.md](docs/architecture.md)).

## Budget alert

The project is meant to cost at most US$ 10 a month. `infra/gcp/budget.sh` creates a budget on the Google Cloud billing account with e-mail alerts at 50%, 90% and 100% of US$ 10. It has not been run yet. A budget alert only warns: it does not stop spending. The Cloud Run service is capped at one instance by `infra/gcp/deploy.sh`.

## Quick start (Docker Compose)

```bash
cp .env.example .env
# set JWT_SECRET (openssl rand -base64 32), METRICS_TOKEN (openssl rand -hex 32)
# and change the three database passwords wherever they appear
docker compose up --build
```

| Service | URL |
| --- | --- |
| API | http://localhost:3000 |
| Prometheus | http://localhost:9090 |
| Mailpit (e-mail caught locally) | http://127.0.0.1:8025 |
| PostgreSQL | 127.0.0.1:5432 |

Compose runs the migrations in a one-shot `migrate` service before the API starts.

## Local development

```bash
cp .env.example .env
docker compose up -d db mailpit
npm install
npm run db:migrate
npm run start:dev -- --env-file .env
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run gate` | lint, typecheck, tests, complexity, comment budget, docs check and static review |
| `npm run test:integration` | tests against a disposable PostgreSQL (needs Docker) |
| `npm run docs` | regenerate the reference pages and the Archify diagrams |
| `npm run docs:check` | check the Markdown pages for AI readability and common AI-writing tells |
| `npm run db:generate` | generate a migration from `src/shared/database/schema.ts` |
| `npm run db:migrate` | apply pending migrations |
| `npm run build` | compile to `dist/` |

## Pre-commit hook

`npm install` points Git at `.githooks/` (the `prepare` script sets `core.hooksPath`). Before every commit the hook regenerates the documentation with `npm run docs`, then runs `npm run gate`. A failure in either step blocks the commit. When both pass, the hook stages `docs/generated/` and `docs/diagrams/`. If `node` is not on the `PATH`, the hook looks for one under nvm, Volta or fnm. Rendering the diagrams needs Archify and a Chrome or Chromium binary, as described in [Development](docs/development.md#diagrams).

To activate it without reinstalling, run `npm run prepare`. To skip it once, use `git commit --no-verify`.

## Project layout

The code is organised by feature. See [docs/architecture.md](docs/architecture.md).

```text
src/
  features/   auth, users, units, services, professionals, availability, bookings,
              classes, absences, notifications, outbox, metrics, occupancy, payments, health
  shared/     config, database, errors, idempotency, openapi, outbox, observe, time and tracing
infra/        Cloud Run scripts, Grafana dashboard and alert, k6 deploy smoke test
```

## Documentation

The full index is in [docs/README.md](docs/README.md). The main pages are:

- [Architecture](docs/architecture.md): containers, module layout, tenancy and roles
- [Data model](docs/data-model.md): what each table holds and the rules the database enforces
- [Authentication](docs/authentication.md): sign-in, access and refresh tokens
- [API](docs/api.md): conventions, errors and the first requests to try
- [Operations](docs/operations.md): Docker Compose, migrations and production settings
- [Runbook](docs/runbook.md): deploy, rollback and secret rotation (in Portuguese)
- [Observability](docs/observability.md): Prometheus metrics and NestJS Observe
- [Development](docs/development.md): setup, the gate and regenerating the docs

## License

UNLICENSED
