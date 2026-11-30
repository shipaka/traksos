-- P9-01 candidate only. Not in the automatic migration directory.
-- Attach preference revisions to the existing nonurgent intent, not orders.
CREATE TABLE planned_contact_preference_revisions (
  intent_id uuid NOT NULL REFERENCES planned_order_intents(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK(revision > 0),
  actor_id uuid NOT NULL REFERENCES users(id),
  request_id text NOT NULL CHECK(request_id ~ '^[A-Za-z0-9._:-]{8,100}$'),
  start_at timestamptz,
  end_at timestamptz,
  time_zone text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(intent_id,revision),
  UNIQUE(intent_id,actor_id,request_id),
  CHECK ((start_at IS NULL AND end_at IS NULL AND time_zone IS NULL)
      OR (start_at IS NOT NULL AND end_at IS NOT NULL AND time_zone IS NOT NULL
          AND end_at > start_at AND length(time_zone) BETWEEN 1 AND 100))
);
-- No update/delete operations in the service. Retention and privileged
-- maintenance policy must be agreed before promoting this candidate.
