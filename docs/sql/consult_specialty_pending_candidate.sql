-- CANDIDATE ONLY. Apply after consult_specialty_quote_candidate.sql only
-- with approved retention, privilege, migration and handoff policies.
ALTER TABLE consult_specialty_quotes
  ADD COLUMN pending_ms bigint,
  ADD COLUMN pending_terms_revision text,
  ADD CONSTRAINT consult_pending_pair CHECK (
    (pending_ms IS NULL AND pending_terms_revision IS NULL) OR
    (pending_ms IS NOT NULL AND pending_terms_revision IS NOT NULL
      AND pending_ms>=issued_ms AND pending_ms<expires_ms
      AND length(btrim(pending_terms_revision))>=1
      AND length(pending_terms_revision)<=128)
  );
-- One unresolved consent across all vehicles, employers, tabs and sessions
-- for the same actor. A consumed quote remains fenced until a separately
-- authorized positive handoff. No expiry or negative lookup clears the fence.
CREATE UNIQUE INDEX consult_pending_actor_once ON consult_specialty_quotes(actor_id)
  WHERE pending_ms IS NOT NULL;
-- Before activation: prevent deletion/clearing of reserved rows through all
-- legacy cleanup/writers; bind consume to the exact reserved terms revision.
-- This candidate alone does not enforce those privileges or lifecycle gates.
