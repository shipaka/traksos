-- Candidate only. Do not execute until retention, ACL, lock order and lifecycle acceptance.
-- Existing waiting_part rows are intentionally NOT backfilled.
CREATE TABLE sto_parts_wait_intervals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES service_bookings(id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  exit_status text,
  CHECK ((ended_at IS NULL) = (exit_status IS NULL)),
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX sto_parts_wait_one_open ON sto_parts_wait_intervals(booking_id) WHERE ended_at IS NULL;
CREATE INDEX sto_parts_wait_history ON sto_parts_wait_intervals(booking_id,started_at DESC,id DESC);
CREATE TABLE sto_parts_wait_details (
  interval_id uuid NOT NULL REFERENCES sto_parts_wait_intervals(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  request_id uuid NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (reason IN ('supplier','delivery','stock','compatibility','customer_decision','other','unknown')),
  forecast_at timestamptz,
  recorded_at timestamptz NOT NULL,
  PRIMARY KEY(interval_id,revision),
  UNIQUE(interval_id,request_id),
  CHECK (forecast_at IS NULL OR forecast_at >= recorded_at)
);
-- One transaction with the canonical status write, even on cancellation/ready.
-- Owner/center/client rebindings must be reviewed before activation.
CREATE FUNCTION sto_parts_wait_capture() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE stamp timestamptz := clock_timestamp();
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    IF OLD.status = 'waiting_part' THEN
      UPDATE sto_parts_wait_intervals SET ended_at=stamp,exit_status=NEW.status
      WHERE booking_id=NEW.id AND ended_at IS NULL;
    END IF;
    IF NEW.status = 'waiting_part' THEN
      INSERT INTO sto_parts_wait_intervals(booking_id,started_at) VALUES (NEW.id,stamp);
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sto_parts_wait_capture_status AFTER UPDATE OF status ON service_bookings
FOR EACH ROW EXECUTE FUNCTION sto_parts_wait_capture();
-- Provision separate DB privileges: trigger-only interval writes, insert-only detail history.
-- Verify all insert/restore/delete/rebind paths and retention before enabling this candidate.
