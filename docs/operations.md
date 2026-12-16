---
description: How to run the Agendai stack with Docker Compose, apply and write database migrations, configure the environment and expose the services safely.
---

# Operations

Use this page to run Agendai in containers, change the database schema, and set the options that matter outside a laptop. The variables themselves are listed in the [generated configuration reference](generated/configuration.md).

## Services

Docker Compose defines five services. The `migrate` service and the `api` service run the same image with different commands.

| Service | Image or build | Purpose | Published port |
| --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | PostgreSQL with the `pgdata` volume. | `127.0.0.1:5432` |
| `migrate` | `Dockerfile`, target `runtime` | Runs `node dist/migrate.js` as the schema owner, then exits. | None |
| `api` | `Dockerfile`, target `runtime` | The NestJS API on port 3000. | `3000:3000`, all interfaces |
| `mailpit` | `axllent/mailpit:v1.27.11` | Catches every e-mail the API sends. Read them on port 8025. | `127.0.0.1:1025`, `127.0.0.1:8025` |
| `prometheus` | `prom/prometheus:v3.7.0` | Scrapes `api:3000/metrics` every 15 seconds and evaluates `prometheus/alerts.yml`. | `127.0.0.1:9090` |

The `api` service starts only after `migrate` succeeds, and `migrate` starts only after `db` reports healthy.

## Starting the stack

```bash
cp .env.example .env
# Set JWT_SECRET (openssl rand -base64 32) and METRICS_TOKEN (openssl rand -hex 32), and replace the three
# database passwords wherever they appear.
docker compose up --build
```

Compose reads `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, the three `DOCKER_..._DATABASE_URL` variables and `JWT_SECRET` from `.env`, and stops with an error when one of them is missing. A `.env` written before Sprint 4 needs the new database variables from `.env.example`. Use `docker compose down` to stop the stack. Add `-v` to delete the database and Prometheus volumes as well.

The database password is set only when the `pgdata` volume is first created. Changing `POSTGRES_PASSWORD` or `DOCKER_DATABASE_URL` later does not change the stored password, so the `migrate` service fails with `password authentication failed`. Either restore the old password, or run `docker compose down -v` to delete the data and start again. See [Observability](observability.md#troubleshooting) for the Prometheus side.

## The image

The `Dockerfile` is a multi-stage build on `node:24.22.3-alpine`:

- The `build` stage installs every dependency and compiles `src/` into `dist/`.
- The `prod-deps` stage installs only production dependencies.
- The `runtime` stage contains the production dependencies, `dist/` and the migration files, sets `NODE_ENV=production`, and runs as the `node` user.

## Migrations

Schema changes go through migrations, never through manual SQL on a running database.

```bash
npm run db:generate -- --name=<change>   # diff src/shared/database/schema.ts against the last snapshot
npm run db:migrate                        # apply pending migrations as MIGRATION_DATABASE_URL
```

`npm run db:migrate` also installs the queue's `pgboss` schema and grants it to the worker. With `PROVISION_DB_LOGINS=true` it creates the API and worker logins from their URLs, which only local stacks use.

Drizzle writes each migration to `drizzle/<timestamp>_<name>/`, with the SQL and a snapshot of the schema after it.

Two rules keep the history safe:

- Never edit a migration that has been applied to any database. Write a new migration instead.
- Drizzle generates `ALTER TABLE ... ADD COLUMN ... NOT NULL` without a backfill. If the table can hold rows, edit the generated file so it adds the column as nullable, fills it, and then sets `NOT NULL`. The `tenant_id_on_child_tables` migration shows that pattern.

Some constraints cannot be written in the Drizzle schema. The `booking_constraints` migration is hand-written and creates the booking exclusion constraint, and `cancel_bookings_without_service` creates the `bookings_service_required` trigger. `group_class_rules` creates the occupancy constraint and the triggers that keep occupancy and seat counters. `drizzle-kit generate` knows about none of them, so keep them when you regenerate the snapshot.

The migrator runs all pending migrations in one transaction. PostgreSQL refuses to use an enum value in the transaction that adds it, so no migration may name `late_cancel` or the outbox status `cancelled` in an index, a constraint or data. A trigger body compares the status as text.

## Local development with a database container

Run only the database in Compose, and run the API on the host:

```bash
docker compose up -d db mailpit
npm run db:migrate
npm run start:dev -- --env-file .env
```

The host uses the database variables that point at `localhost`, and the containers use the `DOCKER_` ones, which point at the `db` service. See [Development](development.md) for the rest of the workflow.

## The outbox worker

The worker runs inside the API process while `WORKER_ENABLED` is `true`. Every 5 seconds it delivers due events: reminders, waitlist offers and offer expiry. The migration job creates the `pgboss` schema, and the worker's role cannot change it.

In production the API refuses to start without `SMTP_URL` while the worker is enabled. Compose points it at Mailpit, so the stack never mails anyone outside the machine. For a real server use `smtps://` or STARTTLS, and set `MAIL_FROM` to a sender that server accepts.

Failed events keep `status = 'failed'` and `last_error`. To send one again:

```sql
UPDATE outbox_events SET status = 'pending', dispatched_at = NULL WHERE tenant_id = '<tenant>' AND id = '<event>';
```

Run that statement as a superuser, or set the tenant first in the same transaction with `SET LOCAL app.tenant_id = '<tenant>'`. Otherwise row level security hides the row and nothing changes.

On Cloud Run the API process has no CPU between requests, so the timer is off (`WORKER_ENABLED=false`) and Cloud Scheduler calls `POST /internal/outbox/drain` every 5 minutes. The route accepts only a Google identity token of `DRAIN_SERVICE_ACCOUNT` for `DRAIN_AUDIENCE`. It takes events for up to `DRAIN_BUDGET_SECONDS`, and overlapping calls never send an event twice.

Two limits protect the mail server: `MAIL_LIMIT_PER_TENANT_PER_HOUR`, and `MAIL_LIMIT_GLOBAL_PER_DAY` for all tenants together, which defaults to 100. Above either one, events wait.

## Exposure

The stack binds the database and Prometheus to `127.0.0.1`, so only the host can reach them. The API is different: `3000:3000` listens on every interface of the host. Anyone who can reach the machine can call the API. `GET /metrics` asks for `METRICS_TOKEN`, and without that variable it does not exist in production. The API description at `/docs` and `/docs-json` is off in production unless `API_DOCS=true`.

For a shared machine or a server, change the API port to `127.0.0.1:3000:3000` and put a reverse proxy with TLS in front of it. Keep `/metrics` on the internal network, or block that path at the proxy. Set `TRUST_PROXY_HOPS` to the number of proxies, or every client shares one rate limit under the proxy's address. Leave it at 0 without a proxy, because a client could then forge `X-Forwarded-For`.

There are two limits: one per IP and route, and one per tenant for authenticated requests. Both count in the memory of one process. With several instances each allows the whole limit, and a restart clears the counts.

## Telemetry in the container

The `api` service passes only the variables listed in `docker-compose.yml`. It does not pass `OBSERVE_APP_KEY` or `OBSERVE_APP_SECRET`, so the containerized API sends no telemetry even when `.env` holds the keys. To enable it, add both variables under `environment` for the `api` service, or set them in the platform that runs the image. Give each environment its own key pair.

## Production checklist

- `JWT_SECRET` comes from a secret store, not from a file in the repository. It must be at least 32 characters.
- `DATABASE_URL` and `WORKER_DATABASE_URL` are two logins, members of `agendai_api` and `agendai_worker`. Neither owns tables, is a superuser or has `BYPASSRLS`, and the API refuses to start otherwise.
- Each environment has its own Observe key pair, set through the environment.
- The API sits behind TLS, and `/metrics` is reachable only from the metrics scraper.
- Migrations run before the new API version starts, as the `migrate` service does in Compose.
