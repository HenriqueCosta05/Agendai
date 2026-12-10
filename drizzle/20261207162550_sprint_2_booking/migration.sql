CREATE TABLE "idempotency_keys" (
	"key" text PRIMARY KEY,
	"fingerprint" text NOT NULL,
	"owner" text,
	"response" json,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_tenant_idempotency_uq";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "service_id" uuid;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "buffer_min" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys" ("expires_at");--> statement-breakpoint
CREATE INDEX "time_off_professional_period_idx" ON "time_off" USING gist ("professional_id","period");--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_buffer_non_negative" CHECK ("buffer_min" >= 0);--> statement-breakpoint
-- NOT VALID keeps older rows, but every insert and update must carry a service. Drizzle cannot express this.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_required" CHECK ("service_id" IS NOT NULL) NOT VALID;