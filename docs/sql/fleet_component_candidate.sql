-- INACTIVE. Requires #345 and physical evidence/position authorization.
create table fleet_component_streams(
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  primary key(organization_id,vehicle_id)
);
create table fleet_component_identities(
  organization_id uuid not null,
  component_id uuid not null,
  vehicle_id uuid not null,
  primary key(organization_id,component_id),
  foreign key(organization_id,vehicle_id) references fleet_component_streams(organization_id,vehicle_id)
);
create table fleet_component_events(
  organization_id uuid not null,vehicle_id uuid not null,
  sequence integer not null check(sequence between 1 and 10000),
  event_id uuid not null,actor_id uuid not null references users(id),
  recorded_at_ms bigint not null check(recorded_at_ms between 0 and 9007199254740991),
  payload jsonb not null check(jsonb_typeof(payload)='object'),
  primary key(organization_id,vehicle_id,sequence),
  unique(organization_id,vehicle_id,event_id),
  foreign key(organization_id,vehicle_id) references fleet_component_streams(organization_id,vehicle_id)
);
-- One stream per vehicle; retain historical vehicle identity after transfer.
-- No price, supplier stock, commission or purchase side effects.
