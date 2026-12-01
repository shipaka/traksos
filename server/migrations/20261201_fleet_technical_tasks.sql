-- Internal technical follow-up only, NOT order/repair/payment data.
create table fleet_technical_tasks (
  id uuid primary key,
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  source_sheet_id uuid not null,
  source_revision integer not null,
  source_defect_id text not null,
  created_at timestamptz not null,
  unique (id,organization_id,vehicle_id),
  foreign key (source_sheet_id,source_revision)
    references fleet_defect_sheet_revisions(sheet_id,revision)
);
create index fleet_technical_tasks_scope on fleet_technical_tasks(organization_id,vehicle_id,id);
create table fleet_technical_task_revisions (
  task_id uuid not null,
  organization_id uuid not null,
  vehicle_id uuid not null,
  revision integer not null check (revision between 1 and 10000),
  actor_id uuid not null references users(id),
  request_id uuid not null,
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  assignment_id uuid references fleet_organization_vehicle_scopes(id),
  status text not null check(status in ('proposed','approved','in_progress','reported','closed','rejected')),
  snapshot jsonb not null,
  changed_at timestamptz not null,
  primary key(task_id,revision),
  unique(organization_id,vehicle_id,actor_id,request_id),
  foreign key(task_id,organization_id,vehicle_id)
    references fleet_technical_tasks(id,organization_id,vehicle_id),
  check (jsonb_typeof(snapshot)='object'
    and (snapshot->>'taskId'=task_id::text) is true
    and (snapshot->>'organizationId'=organization_id::text) is true
    and (snapshot->>'vehicleId'=vehicle_id::text) is true
    and (snapshot->>'revision'=revision::text) is true
    and (snapshot->>'changedBy'=actor_id::text) is true
    and (snapshot->>'status'=status) is true
    and (snapshot->>'assignment' is not distinct from assignment_id::text))
);
