-- #324: first-party low-cardinality observations only; no raw identity or client text.
create table if not exists analytics_observations (
  event_key text primary key check (event_key ~ '^[0-9a-f]{64}$'),
  session_key text not null check (session_key ~ '^[0-9a-f]{64}$'),
  chain_key text not null check (chain_key ~ '^[0-9a-f]{64}$'),
  service_id text not null check (service_id ~ '^[a-z][a-z0-9_]{0,47}$'),
  event_kind text not null check (event_kind in ('view','click','search_start','card_open','form_start','call_attempt')),
  surface text not null check (surface in ('public_home','workspace')),
  platform text not null check (platform in ('desktop_web','mobile_web','android')),
  received_at timestamptz not null default now()
);
create index if not exists analytics_observations_session_time_idx on analytics_observations(session_key, received_at);
create index if not exists analytics_observations_received_idx on analytics_observations(received_at);
