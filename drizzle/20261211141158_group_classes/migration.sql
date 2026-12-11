CREATE TYPE "waitlist_status" AS ENUM('waiting', 'offered', 'accepted', 'expired');--> statement-breakpoint
CREATE TABLE "professional_occupancy" (
	"source_id" uuid PRIMARY KEY,
	"tenant_id" uuid NOT NULL,
	"professional_id" uuid NOT NULL,
	"period" tstzrange NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "class_session_id" uuid;--> statement-breakpoint
ALTER TABLE "class_sessions" ADD COLUMN "professional_id" uuid;--> statement-breakpoint
ALTER TABLE "class_sessions" ADD COLUMN "buffer_min" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "class_sessions" ADD COLUMN "seats_taken" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "class_sessions" ADD COLUMN "seats_held" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "waitlist_entries" ADD COLUMN "status" "waitlist_status" DEFAULT 'waiting'::"waitlist_status" NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_class_seat_uq" ON "bookings" ("class_session_id","client_id") WHERE "status" IN ('pending', 'confirmed');--> statement-breakpoint
CREATE INDEX "class_sessions_tenant_period_idx" ON "class_sessions" USING gist ("tenant_id","period");--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_class_session_id_class_sessions_id_fkey" FOREIGN KEY ("class_session_id") REFERENCES "class_sessions"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_professional_id_professionals_id_fkey" FOREIGN KEY ("professional_id") REFERENCES "professionals"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "professional_occupancy" ADD CONSTRAINT "professional_occupancy_tenant_id_tenants_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_seats_within_capacity" CHECK ("seats_taken" >= 0 AND "seats_held" >= 0 AND "seats_taken" + "seats_held" <= "capacity");