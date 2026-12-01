-- P11-11 additive candidate; not an active migration.
BEGIN;
CREATE TABLE sto_release_recommendation_revisions (
  booking_id uuid NOT NULL,
  revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
  actor_id uuid NOT NULL,
  event text NOT NULL CHECK(event IN ('publish','acknowledge')),
  snapshot jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(booking_id,revision),
  CHECK(jsonb_typeof(snapshot)='object'),
  CHECK(snapshot->>'bookingId' IS NOT NULL AND snapshot->>'bookingId'=booking_id::text),
  CHECK(snapshot->>'revision' IS NOT NULL AND (snapshot->>'revision')::bigint=revision),
  CHECK(jsonb_typeof(snapshot->'items') IS NOT NULL AND jsonb_typeof(snapshot->'items')='array'),
  CHECK(jsonb_array_length(snapshot->'items') BETWEEN 1 AND 20),
  CHECK(revision>1 OR event='publish')
);
-- Runtime SELECT/INSERT only; no backfill, no independent defect register.
-- Retention, deletion, ownership epochs and non-owner DB privileges are release gates.
COMMIT;
