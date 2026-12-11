---
description: How Agendai records events with the booking, delivers them at least once, deduplicates by event id and which e-mail risk it accepts.
---

# ADR 0003: a transactional outbox, delivered at least once

Status: accepted in Sprint 3.

## Context

A booking must not exist without its reminders, and a reminder must not exist for a booking that was refused. Sending mail from the request would couple the API to the mail server, and a crash between the commit and the send would lose the message.

## Decision

The change and its events are written in one database transaction, to `outbox_events`. A relay moves due events to the queue, marking them in the same transaction that creates the job. The consumer then:

1. Reads the event by `tenant_id` and id, and stops unless it is `pending`.
2. Locks what the event is about, then the event row.
3. Reads the current state again, and skips an event that no longer applies.
4. Sends, and marks the event `processed` in the same transaction.

The payload holds ids and instants only, never names or addresses.

## Where deduplication happens

The row in `outbox_events` is the record, keyed by the event id. A job delivered twice, or an event already delivered, finds no `pending` row and sends nothing.

## The window that remains

SMTP offers no exactly-once delivery, and no transaction spans the mail server and the database. If the process dies after the server accepts the message and before the commit, the event is still `pending` and is sent again.

| Option | Failure | Verdict |
| --- | --- | --- |
| Send, then record (chosen) | A reminder can arrive twice. | Accepted: a repeated reminder annoys. |
| Record, then send | A reminder can be lost with no trace. | Refused: a lost reminder is the missed appointment this project exists to prevent. |

A redelivery carries the same `Message-ID`, derived from the event id. Some mail providers drop the repeat, and none is obliged to.

With two channels, a failure in the second channel repeats the first on retry. The WhatsApp channel is a mock that cannot fail. Sprint 6 must record delivery per channel before a real one is added.

## Reminders and cancellation

The reminder handler locks the booking row for share until the mail is out. A cancellation or reschedule that arrives meanwhile waits, and one that committed earlier is seen. No reminder leaves after a cancellation is confirmed. The cost: with a slow mail server, cancelling that one booking can wait up to the 30 second send timeout.

## Limits on sending

Sign-up is open, so anyone can create a tenant and have the API mail any address. Each tenant may send 200 notifications an hour (`MAIL_LIMIT_PER_TENANT_PER_HOUR`), and the rest wait. Subjects are fixed text. The limit slows abuse and does not stop it: many tenants have many limits, and addresses are not verified.

## Consequences

- Events stay in the table after delivery. No job removes them yet.
- A failed event stays as `failed`. To send it again, set `status = 'pending'` and `dispatched_at = NULL`.
- An event whose queue job is lost stays `pending` with `dispatched_at` set, and nothing retries it. Watch `agendai_outbox_pending_events{state="due"}`.
- The relay is the one place that reads events across tenants. Row Level Security in Sprint 4 needs a role for it (RNF-31).
