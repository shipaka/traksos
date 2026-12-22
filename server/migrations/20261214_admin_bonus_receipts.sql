-- Receipt is committed with the original bonus entry and audit.
-- No reason text is duplicated; the original audit/ledger retain it.
create table if not exists admin_bonus_receipts (
  actor_id uuid not null references users(id) on delete cascade,
  request_id uuid not null,
  user_id uuid not null references users(id) on delete cascade,
  intent_sha256 text not null,
  balance integer not null,
  created_at timestamptz not null default now(),
  primary key (actor_id,request_id)
);
