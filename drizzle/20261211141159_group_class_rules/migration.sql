-- Rules of group classes that the Drizzle schema cannot express.
-- Seats of one class overlap by design, so the booking constraint now covers individual bookings only.
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_no_overlap";--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap"
  EXCLUDE USING gist ("professional_id" WITH =, "period" WITH &&)
  WHERE ("status" IN ('pending', 'confirmed') AND "class_session_id" IS NULL);--> statement-breakpoint
-- One constraint over individual bookings and classes together: a professional is in one place at a time.
ALTER TABLE "professional_occupancy" ADD CONSTRAINT "professional_occupancy_no_overlap"
  EXCLUDE USING gist ("professional_id" WITH =, "period" WITH &&);--> statement-breakpoint
INSERT INTO "professional_occupancy" ("source_id", "tenant_id", "professional_id", "period")
  SELECT "id", "tenant_id", "professional_id", "period" FROM "bookings" WHERE "status" IN ('pending', 'confirmed');--> statement-breakpoint
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_professional_required"
  CHECK ("professional_id" IS NOT NULL) NOT VALID;--> statement-breakpoint
CREATE FUNCTION "bookings_occupy"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    DELETE FROM "professional_occupancy" WHERE "source_id" = OLD."id";
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW."class_session_id" IS NULL AND NEW."status"::text IN ('pending', 'confirmed') THEN
      INSERT INTO "professional_occupancy" VALUES (NEW."id", NEW."tenant_id", NEW."professional_id", NEW."period");
    END IF;
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "bookings_occupy" AFTER INSERT OR UPDATE OR DELETE ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "bookings_occupy"();--> statement-breakpoint
CREATE FUNCTION "class_sessions_occupy"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    DELETE FROM "professional_occupancy" WHERE "source_id" = OLD."id";
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW."professional_id" IS NOT NULL THEN
      INSERT INTO "professional_occupancy" VALUES (NEW."id", NEW."tenant_id", NEW."professional_id", NEW."period");
    END IF;
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
-- Not on every update: the seat counters change often and do not move the class.
CREATE TRIGGER "class_sessions_occupy" AFTER INSERT OR DELETE OR UPDATE OF "professional_id", "period" ON "class_sessions"
  FOR EACH ROW EXECUTE FUNCTION "class_sessions_occupy"();--> statement-breakpoint
-- A seat is taken by any booking of the class that was not cancelled. The CHECK on the counters caps them.
CREATE FUNCTION "bookings_count_seats"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  left_session uuid;
  joined_session uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF OLD."status"::text NOT IN ('cancelled', 'late_cancel') THEN
      left_session := OLD."class_session_id";
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW."status"::text NOT IN ('cancelled', 'late_cancel') THEN
      joined_session := NEW."class_session_id";
    END IF;
  END IF;
  IF left_session IS DISTINCT FROM joined_session THEN
    UPDATE "class_sessions" SET "seats_taken" = "seats_taken" - 1 WHERE "id" = left_session;
    UPDATE "class_sessions" SET "seats_taken" = "seats_taken" + 1 WHERE "id" = joined_session;
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "bookings_count_seats" AFTER INSERT OR UPDATE OR DELETE ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "bookings_count_seats"();--> statement-breakpoint
CREATE FUNCTION "waitlist_count_held"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  released uuid;
  held uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF OLD."status" = 'offered' THEN
      released := OLD."session_id";
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW."status" = 'offered' THEN
      held := NEW."session_id";
    END IF;
  END IF;
  IF released IS DISTINCT FROM held THEN
    UPDATE "class_sessions" SET "seats_held" = "seats_held" - 1 WHERE "id" = released;
    UPDATE "class_sessions" SET "seats_held" = "seats_held" + 1 WHERE "id" = held;
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "waitlist_count_held" AFTER INSERT OR UPDATE OR DELETE ON "waitlist_entries"
  FOR EACH ROW EXECUTE FUNCTION "waitlist_count_held"();
