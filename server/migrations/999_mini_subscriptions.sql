create table if not exists mini_subscriptions (
  owner_id text primary key,
  account_id uuid not null unique,
  expires_at timestamptz not null,
  key_hash text unique,
  revoked_at timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists mini_private_reports (
  owner_id text not null references mini_subscriptions(owner_id) on delete cascade,
  id uuid not null,
  observed_at timestamptz not null,
  received_at timestamptz not null default now(),
  payload jsonb not null,
  primary key(owner_id,id)
);
create index if not exists mini_private_reports_owner_date on mini_private_reports(owner_id,observed_at desc,id desc);
