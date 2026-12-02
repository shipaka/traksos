-- Candidate only; apply after sto_night_agreement_candidate.sql on a reviewed schema.
-- Retention and deletion must be coordinated with the agreement revision history.
BEGIN;
CREATE TABLE sto_night_inbox_marks (
  booking_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  outcome text NOT NULL CHECK (outcome IN ('stored','limited')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (booking_id, revision),
  FOREIGN KEY (booking_id, revision)
    REFERENCES sto_night_agreement_revisions(booking_id, revision) ON DELETE CASCADE
);
CREATE INDEX sto_night_inbox_daily_idx ON sto_night_inbox_marks(booking_id,recorded_at) WHERE outcome='stored';
-- No new inbox table; use existing notifications. Restrict writes to the
-- approved application role. Do not replay historical revisions on deployment.
COMMIT;
