-- INACTIVE. Requires #345, own-stock and defect candidates.
create table fleet_internal_repairs(
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,repair_id uuid not null,
  primary key(organization_id,vehicle_id,repair_id)
);
create table fleet_internal_repair_events(
  organization_id uuid not null,vehicle_id uuid not null,repair_id uuid not null,
  sequence integer not null check(sequence between 1 and 1000),
  event_id uuid not null,actor_id uuid not null references users(id),
  at_ms bigint not null check(at_ms between 0 and 9007199254740991),
  payload jsonb not null check(jsonb_typeof(payload)='object'),
  primary key(organization_id,vehicle_id,repair_id,sequence),
  unique(organization_id,vehicle_id,repair_id,event_id),
  foreign key(organization_id,vehicle_id,repair_id) references fleet_internal_repairs(organization_id,vehicle_id,repair_id)
);
create table fleet_internal_repair_material_links(
  organization_id uuid not null,sku_id uuid not null,issue_id uuid not null,
  vehicle_id uuid not null,repair_id uuid not null,line_id uuid not null,
  quantity integer not null check(quantity between 1 and 1000000),
  primary key(organization_id,sku_id,issue_id),
  unique(organization_id,vehicle_id,repair_id,line_id),
  foreign key(organization_id,vehicle_id,repair_id) references fleet_internal_repairs(organization_id,vehicle_id,repair_id),
  foreign key(organization_id,sku_id) references fleet_own_stock_streams(organization_id,sku_id)
);
-- issue_id is a domain identity inside the canonical stock event payload,
-- validated under the common org lock. Not a second stock ledger.
