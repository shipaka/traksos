-- P12-11 candidate ONLY. Not an active migration.
-- Retention, FK/deletion policy, canonical staff/session provider and
-- least-privilege append-only grants must be reviewed before activation.
CREATE TABLE sto_employee_work_time_events (
  station_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 10000),
  request_id uuid NOT NULL,
  event jsonb NOT NULL CHECK (jsonb_typeof(event) = 'object'),
  command jsonb NOT NULL CHECK (jsonb_typeof(command) = 'object'),
  PRIMARY KEY (station_id, employee_id, revision),
  UNIQUE (station_id, employee_id, request_id),
  CHECK (octet_length(event::text) + octet_length(command::text) <= 40000),
  CHECK (event->>'stationId' IS NOT DISTINCT FROM station_id::text),
  CHECK (event->>'employeeId' IS NOT DISTINCT FROM employee_id::text),
  CHECK (event->>'id' IS NOT DISTINCT FROM request_id::text),
  CHECK (event->>'expectedRevision' IS NOT DISTINCT FROM (revision-1)::text),
  CHECK (command->>'stationId' IS NOT DISTINCT FROM station_id::text),
  CHECK (command->>'employeeId' IS NOT DISTINCT FROM employee_id::text),
  CHECK (command->>'requestId' IS NOT DISTINCT FROM request_id::text),
  CHECK (command->>'expectedRevision' IS NOT DISTINCT FROM (revision-1)::text)
);
-- Runtime role must not own this table or have UPDATE/DELETE/TRUNCATE rights.
-- Grant provisioning belongs to deployment security review; do not activate by copying this file.
