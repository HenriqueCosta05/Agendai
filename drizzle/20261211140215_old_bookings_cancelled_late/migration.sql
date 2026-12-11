-- A booking without a service can be cancelled, and a late cancellation is a cancellation too.
-- Compared as text: the migrator runs every pending migration in one transaction, where a new enum value is unusable.
CREATE OR REPLACE FUNCTION "bookings_require_service"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."service_id" IS NULL AND (TG_OP = 'INSERT' OR OLD."service_id" IS NOT NULL
      OR NEW."status"::text NOT IN ('cancelled', 'late_cancel')) THEN
    RAISE check_violation USING MESSAGE = 'a booking needs a service', CONSTRAINT = 'bookings_service_required';
  END IF;
  RETURN NEW;
END
$$;
