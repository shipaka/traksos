-- CANDIDATE ONLY. Requires ECU index and source rights candidate schemas.
-- No roles or permissions in users.roles are added by this schema.
create table techbase_ecu_review_tasks (
  id uuid primary key,
  snapshot_id uuid not null unique references techbase_ecu_snapshots(id),
  snapshot_digest text not null check(snapshot_digest ~ '^[0-9a-f]{64}$'),
  author_id uuid not null references users(id),
  reviewer_id uuid not null references users(id),
  assigned_by uuid not null references users(id),
  base_generation integer not null check(base_generation>=0),
  qualification_ref text not null check(length(qualification_ref) between 1 and 120),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  state text not null check(state in ('pending','approved','rejected','withdrawn')),
  revision integer not null check(revision>0),
  check(author_id<>reviewer_id and assigned_by<>reviewer_id)
);
create index techbase_ecu_review_queue on techbase_ecu_review_tasks(reviewer_id,state,created_at,id);
create table techbase_ecu_review_events (
  task_id uuid not null references techbase_ecu_review_tasks(id),
  revision integer not null check(revision>0),
  actor_id uuid not null references users(id),
  action text not null check(action in ('assign','approve','reject','withdraw')),
  reason text not null check(length(reason) between 10 and 500),
  created_at timestamptz not null default now(),
  primary key(task_id,revision)
);
-- One assignment per immutable snapshot. Rejected, withdrawn or stale
-- snapshots require a fresh draft; no silent reassignment or approval reuse.
-- All writes lock techbase_ecu_index_state FOR UPDATE first, after actor locks.
