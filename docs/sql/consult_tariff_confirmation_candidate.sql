-- CANDIDATE ONLY: not an active migration.
-- Purpose-specific short-lived authentication grants, not a second user/session store.
create table consult_tariff_confirmations (
  actor_id uuid primary key references users(id) on delete cascade,
  session_hash text not null references sessions(token_hash) on delete cascade,
  grant_hash text not null unique check (grant_hash ~ '^[0-9a-f]{64}$'),
  credential_digest text not null check (credential_digest ~ '^[0-9a-f]{64}$'),
  settings_audit_id bigint not null check(settings_audit_id > 0),
  pricing_digest text not null check (pricing_digest ~ '^[0-9a-f]{64}$'),
  last_decision_id bigint check(last_decision_id > 0),
  decision text not null check(decision in ('approve','revoke')),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  check (expires_at > issued_at and expires_at <= issued_at + interval '121 seconds')
);
-- Restrict table to approved server role; no generic admin CRUD, client reads,
-- logging of grant/credential digests, or backup exposure. Review grants,
-- restore invalidation, cleanup and DB privilege enforcement before migration.
