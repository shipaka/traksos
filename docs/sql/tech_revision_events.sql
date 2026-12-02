-- P12-14 candidate ONLY. Not an active migration.
-- Require a non-owner runtime role with SELECT/INSERT only after security review.
CREATE TABLE tech_revision_events (
  document_id text NOT NULL CHECK (document_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$'),
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 10000),
  event_id text NOT NULL CHECK (event_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$'),
  event jsonb NOT NULL CHECK (jsonb_typeof(event) = 'object'),
  command jsonb NOT NULL CHECK (jsonb_typeof(command) = 'object'),
  PRIMARY KEY(document_id,sequence),
  UNIQUE(document_id,event_id),
  CHECK (event->>'documentId' IS NOT DISTINCT FROM document_id),
  CHECK (command->>'documentId' IS NOT DISTINCT FROM document_id),
  CHECK (event->>'eventId' IS NOT DISTINCT FROM event_id),
  CHECK (command->>'eventId' IS NOT DISTINCT FROM event_id),
  CHECK (event->>'sequence' IS NOT DISTINCT FROM sequence::text),
  CHECK (command->>'expectedSequence' IS NOT DISTINCT FROM (sequence-1)::text)
);
-- No UPDATE/DELETE grants. Table owner and migration role must remain separate
-- from runtime; review retention/backup and audit privileges before migration.
