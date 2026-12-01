-- CANDIDATE ONLY. No active migration.
create table mini_report_protected_photos (
  report_owner_id text not null,
  report_id uuid not null,
  id uuid not null,
  metadata jsonb not null,
  iv bytea not null check(octet_length(iv)=12),
  tag bytea not null check(octet_length(tag)=16),
  ciphertext bytea not null check(octet_length(ciphertext) between 1000 and 1400000),
  state text not null check(state in ('protected_verified','revoked')),
  created_at timestamptz not null default now(),
  primary key(report_owner_id,report_id,id),
  foreign key(report_owner_id,report_id) references mini_private_reports(owner_id,id) on delete cascade,
  check(jsonb_typeof(metadata)='object'),
  check(coalesce(metadata->>'id'=id::text,false)),
  check(coalesce(metadata->>'reportOwnerId'=report_owner_id,false)),
  check(coalesce(metadata->>'reportId'=report_id::text,false)),
  check(octet_length(metadata::text)<=8192)
);
-- Runtime roles, state transitions, key custody/rotation, quotas, dedup,
-- erasure and verified processor integration require review before activation.
-- No public object URL, direct client access, or reuse of order photo ACL.
