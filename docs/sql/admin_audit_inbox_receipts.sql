-- INACTIVE candidate. Review permissions, owner retention, locks and migrations before enabling.
-- Metadata for idempotent inbox delivery only; audit_log remains canonical.
create table admin_audit_inbox_receipts (
  owner_id uuid not null references users(id) on delete cascade,
  signal_digest text not null check (signal_digest ~ '^[0-9a-f]{64}$'),
  level integer not null check (level in (1,2)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id,signal_digest)
);
-- Runtime privileges should prevent arbitrary updates/deletion, except approved retention.
-- Do not apply before verifying account deletion and receipt lifecycle policy.
