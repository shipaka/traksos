-- INACTIVE candidate. Apply only after the #345 organization schema and
-- verified organization/vehicle authorization adapter are integrated.
-- Do not apply to a live database or copy into migrations independently.
create table fleet_defects (
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  defect_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,vehicle_id,defect_id)
);
-- vehicle_id is a historical identifier, not a cascade FK: garage deletion
-- must not erase the organization's record. The write adapter must verify
-- actual vehicle membership before accepting the first or any later event.
create table fleet_defect_events (
  organization_id uuid not null,
  vehicle_id uuid not null,
  defect_id uuid not null,
  sequence integer not null check (sequence between 1 and 1000),
  event_id uuid not null,
  actor_id uuid not null references users(id),
  at_ms bigint not null check (at_ms between 0 and 9007199254740991),
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  primary key (organization_id,vehicle_id,defect_id,sequence),
  unique (organization_id,vehicle_id,defect_id,event_id),
  foreign key (organization_id,vehicle_id,defect_id)
    references fleet_defects(organization_id,vehicle_id,defect_id)
);
-- Append-only through application service. Database grants/retention policy
-- and immutable audit enforcement are release gates, not implied by DDL.
