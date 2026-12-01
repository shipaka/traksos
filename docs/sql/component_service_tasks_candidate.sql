-- INACTIVE. Exact component task is a projection over append-only events.
-- Requires #345 organization foundation + canonical component/policy FKs.
create table fleet_component_task_events(
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  component_id uuid not null,
  installation_event_id uuid not null,
  policy_revision_id uuid not null,
  sequence integer not null check(sequence between 1 and 1000),
  event_id uuid not null,
  actor_id uuid not null references users(id),
  at_ms bigint not null check(at_ms between 0 and 8640000000000000),
  payload jsonb not null check(jsonb_typeof(payload)='object'),
  primary key(organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id,sequence),
  unique(organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id,event_id)
);
-- Writes serialized on fleet_organizations row. No update/delete endpoints.
-- DB grants, retention, policy FK and historical ownership must be approved.
