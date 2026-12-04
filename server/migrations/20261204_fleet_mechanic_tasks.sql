-- Internal fleet pilot task planning; not repair proof, official admission,
-- external order, payment or a new access grant. Empty on migration.
create table fleet_mechanic_tasks (
  id uuid primary key default gen_random_uuid(),
  vehicle_scope_id uuid not null references fleet_organization_vehicle_scopes(id),
  created_by uuid not null references users(id),
  request_id uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  title text not null check (length(btrim(title)) between 1 and 160),
  instructions text not null check (length(instructions)<=2000),
  due_on date,
  state text not null default 'assigned' check (state in ('assigned','in_progress','reported_done','accepted','cancelled')),
  version integer not null default 1 check (version between 1 and 10000),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique(vehicle_scope_id,created_by,request_id)
);
create index fleet_mechanic_tasks_scope_page on fleet_mechanic_tasks(vehicle_scope_id,created_at desc,id desc);
create table fleet_mechanic_task_events (
  task_id uuid not null references fleet_mechanic_tasks(id),
  version integer not null check (version between 1 and 10000),
  actor_id uuid not null references users(id),
  request_id uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  state text not null check (state in ('assigned','in_progress','reported_done','accepted','cancelled')),
  note text not null check (length(note)<=1000),
  created_at timestamptz not null default clock_timestamp(),
  primary key(task_id,version),
  unique(task_id,actor_id,request_id)
);

-- Task events are evidence, not editable comments. Never modify/delete history.
create function fleet_mechanic_task_events_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'Fleet mechanic task events are immutable' using errcode='23514';
end; $$;
create trigger fleet_mechanic_task_events_immutable_trg before update or delete on fleet_mechanic_task_events
  for each row execute function fleet_mechanic_task_events_immutable();
