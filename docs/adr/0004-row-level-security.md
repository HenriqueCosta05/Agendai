---
description: Why PostgreSQL row level security guards tenant isolation in Agendai, which roles connect, how the tenant is set per transaction and what it costs.
---

# ADR 0004: row level security by tenant

Accepted on 2026-12-11.

## Context

Every business table carries `tenant_id`, and every query filters on it. One forgotten filter would show one clinic the data of another, and no test proves that a query nobody has written yet will filter. PostgreSQL can refuse those rows itself.

Row level security does nothing for a superuser, for a role with `BYPASSRLS`, or, without `FORCE`, for the owner of the table. An API that connects as the owner is not protected at all.

## Decision

Two processes connect with their own logins, each a member of one group role:

| Role | Used by | Across tenants |
| --- | --- | --- |
| `agendai_api` | HTTP requests | Nothing |
| `agendai_worker` | Outbox relay, delivery, queue | `outbox_events` and the `pgboss` schema |

Every table with a tenant has `ENABLE` and `FORCE ROW LEVEL SECURITY` and one policy, `tenant_id = current_tenant_id()`. The function reads `app.tenant_id`, and an unset or empty value matches no row.

`ScopedPool` sets the value with `set_config(..., true)` inside each transaction, which is `SET LOCAL` with a parameter. A statement that runs outside a transaction gets one. Nothing stays on the connection, so the same code works behind a transaction pooler.

The request gets its tenant in one place, `JwtAuth.validate`. The worker takes it from the job before its first query.

Two reads happen before a tenant is known, each limited by a policy to one row:

- `users` by `app.user_id`, for the owner of an access token.
- `users` by `app.login_email`, for sign-in and sign-up.

`refresh_tokens` and `idempotency_keys` have no `tenant_id` and no policy. Their keys are digests of secrets or of tenant, user and client key. Only `agendai_api` can read them.

In production the process checks both logins at startup and exits if one is a superuser, has `BYPASSRLS`, owns tables or belongs to the wrong role.

## Alternatives

- **Only application filters.** This is what the project had. It stays, but it is no longer the only barrier.
- **A tenant argument on every repository call.** It makes the scope visible at each call site, and every call site becomes one more place to forget it. Forgetting it with the pool wrapper returns no rows, which a test notices.
- **`SET` on the connection when it leaves the pool.** The value would survive the request, and a transaction pooler would hand it to another client.
- **`SECURITY DEFINER` functions for sign-in.** With `FORCE`, they need an owner with its own policy. A narrow policy does the same with less machinery.

## Consequences

- A lone statement now takes four round trips: `begin`, `set_config`, the statement and `commit`. Next to the database this is a few milliseconds per request. Keep the API and the database in one region.
- The settings are chosen by the application, so row level security guards against a missing filter, not against SQL injection. Queries stay parameterized.
- A later data migration runs as the owner and sees no rows. It must run `ALTER TABLE ... NO FORCE ROW LEVEL SECURITY` before the change and `FORCE` after it, in the same migration.
- `pg_dump` as the owner fails on the protected tables. Backups need the provider's own snapshots or a role with `BYPASSRLS` that nothing else uses.
- A new table with `tenant_id` needs a policy and grants. An integration test fails when the policy is missing.
