-- Row level security by tenant. The serving revision must already set app.tenant_id: see docs/runbook.md.
-- A setting that ended with its transaction reads as '', so nullif turns it back into "no tenant".
CREATE FUNCTION "current_tenant_id"() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;--> statement-breakpoint
-- FORCE applies the policies to the owner of the tables too. A role with BYPASSRLS still skips them.
DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['users', 'units', 'services', 'professionals', 'schedules', 'time_off',
    'class_sessions', 'professional_occupancy', 'bookings', 'waitlist_entries', 'outbox_events']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_tenant_id()) '
        'WITH CHECK (tenant_id = current_tenant_id())', name);
  END LOOP;
END
$$;--> statement-breakpoint
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "tenants" USING ("id" = current_tenant_id()) WITH CHECK ("id" = current_tenant_id());--> statement-breakpoint
-- Before the tenant is known: the caller of an access token reads their own row.
CREATE POLICY "users_own_row" ON "users" FOR SELECT
  USING ("id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
-- Sign-in and sign-up read the one row of the e-mail they were given.
CREATE POLICY "users_by_login" ON "users" FOR SELECT
  USING ("email" = nullif(current_setting('app.login_email', true), ''));--> statement-breakpoint
-- The only table the worker reads across tenants, to find what is due.
CREATE POLICY "outbox_worker" ON "outbox_events" TO agendai_worker USING (true) WITH CHECK (true);
