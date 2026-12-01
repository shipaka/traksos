-- INACTIVE. Requires #345 live organization/ownership/scope authorization.
-- One organization stream serializes assignment, rename and archive history.
create table fleet_reporting_unit_events(
  organization_id uuid not null references fleet_organizations(id),
  sequence integer not null check(sequence between 1 and 20000),
  event_id uuid not null,actor_id uuid not null references users(id),
  at_ms bigint not null check(at_ms between 0 and 9007199254740991),
  payload jsonb not null check(jsonb_typeof(payload)='object'),
  primary key(organization_id,sequence),
  unique(organization_id,event_id)
);
-- Common organization lock required for all writers. Historical IDs retained.
-- No ACL entries, new legal entities, payroll or external order changes.
