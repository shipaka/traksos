-- INACTIVE. Apply after approved #345 and fleet_component_candidate.sql,
-- never alongside an alternative service registry. No backfill of guessed policies.
-- New exact composite identity key, plus FK to canonical installation event.
alter table fleet_component_identities add constraint fleet_component_identity_vehicle_unique
  unique(organization_id,vehicle_id,component_id);
create table fleet_component_service_revisions(
  organization_id uuid not null,
  vehicle_id uuid not null,
  component_id uuid not null,
  installation_event_id uuid not null,
  revision_id uuid not null,
  previous_revision_id uuid,
  sequence integer not null check(sequence between 1 and 1001),
  actor_id uuid not null references users(id),
  recorded_at_ms bigint not null check(recorded_at_ms between 0 and 8640000000000000),
  command jsonb not null check(jsonb_typeof(command)='object'),
  proof jsonb,
  primary key(organization_id,vehicle_id,component_id,installation_event_id,sequence),
  unique(organization_id,revision_id),
  unique(organization_id,vehicle_id,component_id,installation_event_id,revision_id),
  unique(organization_id,vehicle_id,component_id,installation_event_id,previous_revision_id),
  foreign key(organization_id,vehicle_id,component_id)
    references fleet_component_identities(organization_id,vehicle_id,component_id),
  foreign key(organization_id,vehicle_id,installation_event_id)
    references fleet_component_events(organization_id,vehicle_id,event_id),
  foreign key(organization_id,vehicle_id,component_id,installation_event_id,previous_revision_id)
    references fleet_component_service_revisions(organization_id,vehicle_id,component_id,installation_event_id,revision_id),
  check((sequence=1 and previous_revision_id is null and command->>'kind'='policy' and proof is null)
     or (sequence>1 and previous_revision_id is not null and command->>'kind'='service' and proof is not null and jsonb_typeof(proof)='object'))
);
-- Append-only through authorized writer with organization lock. Runtime
-- verifies mount event kind/ownership, chain, repair evidence and exact CAS.
-- Review DELETE/UPDATE grants and retention before migration.
-- Candidate FKs for existing task/reminder tables after verified backfill:
-- foreign key(organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id)
-- references fleet_component_service_revisions(organization_id,vehicle_id,component_id,installation_event_id,revision_id)
