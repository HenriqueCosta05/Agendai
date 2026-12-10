-- A CHECK cannot see the old row, so a trigger demands the service and lets only old rows be cancelled.
CREATE FUNCTION "bookings_require_service"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."service_id" IS NULL AND (TG_OP = 'INSERT' OR OLD."service_id" IS NOT NULL OR NEW."status" <> 'cancelled') THEN
    RAISE check_violation USING MESSAGE = 'a booking needs a service', CONSTRAINT = 'bookings_service_required';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_service_required";--> statement-breakpoint
CREATE TRIGGER "bookings_service_required" BEFORE INSERT OR UPDATE ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "bookings_require_service"();
