-- #324: server-issued measurement grants; raw UUID bearer never stored.
-- Keep revoked grant rows for quota accounting until retention cleanup.
create table if not exists analytics_consent_grants (
  session_key text primary key check (session_key ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > issued_at)
);
create index if not exists analytics_consent_issued_idx on analytics_consent_grants(issued_at);
create index if not exists analytics_consent_expiry_idx on analytics_consent_grants(expires_at);
