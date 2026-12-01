-- CANDIDATE ONLY: not under server/migrations; do not apply before approval.
create table techbase_ecu_snapshots (
  id uuid primary key,
  request_id uuid not null,
  author_id uuid not null references users(id),
  payload jsonb not null,
  payload_digest text not null check(payload_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  unique(author_id,request_id)
);
create table techbase_ecu_index_state (
  singleton boolean primary key default true check(singleton),
  generation integer not null check(generation>=0),
  active_id uuid references techbase_ecu_snapshots(id)
);
insert into techbase_ecu_index_state(singleton,generation,active_id) values(true,0,null);
create table techbase_ecu_index_events (
  generation integer primary key check(generation>0),
  snapshot_id uuid not null references techbase_ecu_snapshots(id),
  previous_id uuid references techbase_ecu_snapshots(id),
  action text not null check(action in ('publish','revoke')),
  actor_id uuid not null references users(id),
  reason text not null check(length(reason) between 10 and 500),
  created_at timestamptz not null default now(),
  check(action<>'revoke' or previous_id=snapshot_id)
);
-- Snapshot may be published only once; a revoked/superseded version cannot return.
create unique index techbase_ecu_publish_once on techbase_ecu_index_events(snapshot_id) where action='publish';
