ALTER TYPE "outbox_status" ADD VALUE 'cancelled';--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "aggregate_id" uuid;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "dispatched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "processed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "last_error" text;--> statement-breakpoint
-- No code wrote to this table before, but a row inserted by hand must not stop the migration.
UPDATE "outbox_events" SET "aggregate_id" = "id", "due_at" = "created_at";--> statement-breakpoint
ALTER TABLE "outbox_events" ALTER COLUMN "aggregate_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "outbox_events" ALTER COLUMN "due_at" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "outbox_events_due_idx" ON "outbox_events" ("due_at") WHERE "status" = 'pending' AND "dispatched_at" IS NULL;--> statement-breakpoint
CREATE INDEX "outbox_events_aggregate_idx" ON "outbox_events" ("tenant_id","aggregate_id");--> statement-breakpoint
CREATE INDEX "outbox_events_sent_idx" ON "outbox_events" ("tenant_id","processed_at");