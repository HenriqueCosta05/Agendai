-- Group roles without a password. The login of each process is a member of exactly one of them.
-- Everything here only adds, so the revision serving before this migration keeps working.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'agendai_api') THEN
    CREATE ROLE agendai_api NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'agendai_worker') THEN
    CREATE ROLE agendai_worker NOLOGIN;
  END IF;
END
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO agendai_api, agendai_worker;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "tenants", "users", "units", "services", "professionals", "schedules", "time_off", "class_sessions",
  "professional_occupancy", "bookings", "waitlist_entries", "outbox_events", "idempotency_keys", "refresh_tokens"
  TO agendai_api;--> statement-breakpoint
-- The worker reads what a notification says and passes a waitlist seat on. Nothing else.
GRANT SELECT ON "bookings", "units", "services", "professionals" TO agendai_worker;--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "email") ON "users" TO agendai_worker;--> statement-breakpoint
GRANT SELECT, UPDATE ON "class_sessions", "waitlist_entries" TO agendai_worker;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "outbox_events" TO agendai_worker;--> statement-breakpoint
-- FOR SHARE on a booking needs UPDATE on one column. This one changes nothing that matters.
GRANT UPDATE ("created_at") ON "bookings" TO agendai_worker;
