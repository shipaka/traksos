create table if not exists mini_research_keys (
  id uuid primary key,
  secret_hash text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create table if not exists mini_research_events (
  id uuid primary key,
  key_id uuid not null references mini_research_keys(id),
  received_at timestamptz not null default now(),
  payload jsonb not null
);
create index if not exists mini_research_events_received_idx on mini_research_events(received_at,id);
