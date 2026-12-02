-- Candidate only. Not an active migration.
-- Single current bucket per operation and identity, no bearer, session hash, policy
-- revision, proof, audit records or personal content. Apply only after review.
create table admin_audit_owner_budget (
  operation text not null check (operation in ('grant','read')),
  identity text not null check (
    identity='global' or identity ~ '^owner:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  bucket bigint not null check (bucket>=0 and bucket<=144000000000),
  used integer not null check (used between 1 and 120),
  primary key(operation,identity)
);
-- Runtime role requires only reviewed select/insert/update privileges;
-- no delete/reset or direct client access. Retention for retired owners is separate.
