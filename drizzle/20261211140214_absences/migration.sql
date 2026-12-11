ALTER TYPE "booking_status" ADD VALUE 'late_cancel';--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "absence_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "absence_recorded_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "bookings_absences_idx" ON "bookings" ("tenant_id","client_id","absence_at") WHERE "absence_at" IS NOT NULL;