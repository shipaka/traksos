-- Private organizational driver observations; never a paid order or diagnosis.
-- Period identifiers must come from the verified ownership cutover, not user input.
create table fleet_driver_reports (
  id uuid primary key,
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  ownership_period_id uuid not null,
  reporter_id uuid not null references users(id),
  reporter_membership_id uuid not null references fleet_organization_memberships(id),
  created_at timestamptz not null,
  unique(id,organization_id,vehicle_id,ownership_period_id)
);
create index fleet_driver_reports_scope on fleet_driver_reports(organization_id,vehicle_id,ownership_period_id,id);
create table fleet_driver_report_revisions (
  report_id uuid not null,
  organization_id uuid not null,
  vehicle_id uuid not null,
  ownership_period_id uuid not null,
  revision integer not null check(revision between 1 and 10000),
  actor_id uuid not null references users(id),
  request_id uuid not null,
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  status text not null check(status in ('submitted','reviewing','awaiting_owner','closed')),
  snapshot jsonb not null,
  changed_at timestamptz not null,
  primary key(report_id,revision),
  unique(organization_id,vehicle_id,ownership_period_id,actor_id,request_id),
  foreign key(report_id,organization_id,vehicle_id,ownership_period_id)
    references fleet_driver_reports(id,organization_id,vehicle_id,ownership_period_id),
  check (jsonb_typeof(snapshot)='object'
    and (snapshot->>'id'=report_id::text) is true
    and (snapshot->>'organizationId'=organization_id::text) is true
    and (snapshot->>'vehicleId'=vehicle_id::text) is true
    and (snapshot->>'ownershipPeriodId'=ownership_period_id::text) is true
    and (snapshot->>'revision'=revision::text) is true
    and (snapshot->>'changedBy'=actor_id::text) is true
    and (snapshot->>'status'=status) is true)
);
