-- Profile names come from the diagnostic catalogue, never the owner's garage.
create table if not exists mini_journal_profiles (
  profile text primary key,
  paused boolean not null default false,
  changed_at timestamptz not null default now()
);
create table if not exists mini_journal_sessions (
  seq bigserial primary key,
  owner_id text not null references mini_subscriptions(owner_id) on delete cascade,
  id uuid not null,
  profile text not null references mini_journal_profiles(profile),
  received_at timestamptz not null default now(),
  payload jsonb not null,
  unique(owner_id,id)
);
create index if not exists mini_journal_owner_time on mini_journal_sessions(owner_id,received_at);
create index if not exists mini_journal_profile_time on mini_journal_sessions(profile,received_at);
create index if not exists mini_journal_time on mini_journal_sessions(received_at);
