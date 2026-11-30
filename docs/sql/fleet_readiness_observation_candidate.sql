-- INACTIVE. Requires #345 and reviewed historical membership source.
-- One observation represents a completed, bounded interval with provenance.
-- An open-ended outage or order state does not silently become evidence.
create table fleet_readiness_observations (
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  observation_id uuid not null,
  from_ms bigint not null check(from_ms>=0),
  to_ms bigint not null check(to_ms>from_ms and to_ms<=9007199254740991 and to_ms-from_ms<=31622400000),
  source_type text not null check(source_type in ('inspection','repair_record','operator_observation')),
  source_ref uuid not null,
  primary key(organization_id,vehicle_id,observation_id)
);
create index fleet_readiness_observation_period on fleet_readiness_observations(organization_id,vehicle_id,from_ms,to_ms);
create table fleet_readiness_observation_events (
  organization_id uuid not null,vehicle_id uuid not null,observation_id uuid not null,
  sequence integer not null check(sequence between 1 and 3),
  event_id uuid not null,actor_id uuid not null references users(id),
  at_ms bigint not null check(at_ms between 0 and 9007199254740991),
  payload jsonb not null check(jsonb_typeof(payload)='object'),
  primary key(organization_id,vehicle_id,observation_id,sequence),
  unique(organization_id,vehicle_id,observation_id,event_id),
  foreign key(organization_id,vehicle_id,observation_id)
    references fleet_readiness_observations(organization_id,vehicle_id,observation_id)
);
-- Append-only; withdrawal is an event, not deletion. No roadworthiness.
-- Source ownership and historical exposure checked by authorization adapters.
