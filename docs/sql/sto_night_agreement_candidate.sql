-- P10-12 candidate only. Not in the automatic migration directory.
-- Review lock impact, retention and rollback on a disposable PostgreSQL first.
BEGIN;
ALTER TABLE service_bookings ADD COLUMN night_binding_revision bigint NOT NULL DEFAULT 1;
ALTER TABLE service_centers ADD COLUMN night_schedule_revision bigint NOT NULL DEFAULT 1;

-- Conservative fencing: even unrelated canonical updates invalidate proposals.
-- No timestamp collisions or resurrection after reverting a prior value.
CREATE FUNCTION sto_night_bump_booking_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.night_binding_revision := OLD.night_binding_revision + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER sto_night_booking_revision BEFORE UPDATE ON service_bookings
FOR EACH ROW EXECUTE FUNCTION sto_night_bump_booking_revision();

CREATE FUNCTION sto_night_bump_center_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.night_schedule_revision := OLD.night_schedule_revision + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER sto_night_center_revision BEFORE UPDATE ON service_centers
FOR EACH ROW EXECUTE FUNCTION sto_night_bump_center_revision();

-- Snapshots do not cascade/delete or prevent removal of canonical records.
-- Access is always conditioned on a live canonical booking and membership.
CREATE TABLE sto_night_agreement_revisions (
  booking_id uuid NOT NULL,
  center_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  snapshot jsonb NOT NULL,
  PRIMARY KEY (booking_id, revision),
  CHECK (jsonb_typeof(snapshot) = 'object'),
  CHECK ((snapshot->>'bookingId') IS NOT NULL AND snapshot->>'bookingId'=booking_id::text),
  CHECK ((snapshot->>'centerId') IS NOT NULL AND snapshot->>'centerId'=center_id::text),
  CHECK ((snapshot->>'revision') IS NOT NULL AND (snapshot->>'revision')::bigint=revision)
);
-- Runtime adapter only inserts. Before activation grant SELECT/INSERT only
-- on this table to the non-owner application role; retention needs explicit policy.
COMMIT;
