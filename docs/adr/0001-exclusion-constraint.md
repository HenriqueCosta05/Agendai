---
description: Why Agendai prevents double bookings with a PostgreSQL exclusion constraint instead of locking rows with SELECT FOR UPDATE.
---

# ADR 0001: an exclusion constraint prevents double bookings

Status: accepted in Sprint 2.

## Context

A professional must never hold two active bookings that overlap. Requests for the same time arrive together, from one API instance or several, and each booking covers a time range (the service plus its buffer), not a fixed slot row.

## Decision

The database owns the rule. The constraint `bookings_no_overlap` excludes two rows with the same `professional_id` and overlapping `period` while their status is `pending` or `confirmed`:

```sql
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap"
  EXCLUDE USING gist ("professional_id" WITH =, "period" WITH &&)
  WHERE ("status" IN ('pending', 'confirmed'));
```

The API inserts or updates without checking for conflicts first. PostgreSQL error `23P01` becomes `409 SLOT_TAKEN`. The `btree_gist` extension, which the constraint needs, is created by the same versioned migration.

## Sprint 3: group classes

Seats of one class share a time, so `bookings_no_overlap` now covers only bookings without a `class_session_id`. A second constraint, `professional_occupancy_no_overlap`, covers individual bookings and class sessions together. Triggers keep that table, so a class and an individual booking cannot overlap.

## Why not SELECT FOR UPDATE

`SELECT ... FOR UPDATE` locks rows that exist. A free time has no row, so two transactions both find nothing, both lock nothing and both insert. Closing that gap needs another measure:

| Alternative | Why it was not chosen |
| --- | --- |
| Lock the professional's row, then check, then insert | Correct only while every writer remembers to take the lock. A script, a new endpoint or a manual fix that skips it can double book. |
| `SERIALIZABLE` isolation | Correct, but every writer must use it and retry serialization failures. |
| Materialized slot rows with a unique index | Ties bookings to one grid, and buffers or new durations require rebuilding the slots. |

A constraint holds for every writer, needs no read before the write and has no window between check and insert.

## The advisory lock

Many concurrent inserts that conflict with each other can deadlock inside the GiST index (error `40P01`). Each booking transaction therefore takes `pg_advisory_xact_lock` keyed by the professional, which queues writers of one agenda. The lock is not the guarantee: removing it can cause errors under contention, never a double booking.

## Consequences

- Conflicts cost one failed insert, and other professionals are not blocked.
- Drizzle cannot express the constraint, so it lives in a SQL migration and a change to it is written by hand.
- The constraint covers `pending` as well as `confirmed`. A future flow that creates pending bookings holds the time until they are cancelled.
- Rescheduling is an `UPDATE` in one transaction. A refusal rolls back, and the booking keeps its old time.
- Time off is not part of the constraint. The API checks it before writing, so time off added at the same instant as a booking is not caught.
