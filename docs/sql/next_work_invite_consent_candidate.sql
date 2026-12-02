-- CANDIDATE ONLY. Not an active migration.
-- Account-wide preference for cabinet hints only; no push consent.
create table next_work_invite_consent (
  performer_id uuid primary key references users(id) on delete cascade,
  enabled boolean not null,
  revision bigint not null check (revision between 1 and 9007199254740991),
  terms_version text not null check (terms_version ~ '^[a-zA-Z0-9._-]{1,64}$'),
  updated_at timestamptz not null
);
-- Restrict writers to the explicit self-service flow. Account erasure and
-- other writers must participate in the same lock/revision protocol.
