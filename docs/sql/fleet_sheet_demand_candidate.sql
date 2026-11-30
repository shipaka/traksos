-- INACTIVE. Requires inspection sheet, own catalog, #345 and stock candidates.
-- A demand reference identifies a SKU within a confirmed revision, not an
-- allocation or an authorization to buy. Never reuse a ref for another revision.
create table fleet_sheet_demand_refs (
  organization_id uuid not null,
  vehicle_id uuid not null,
  sheet_id uuid not null,
  sheet_version integer not null,
  sku_id uuid not null,
  demand_ref uuid not null,
  primary key (organization_id,vehicle_id,sheet_id,sheet_version,sku_id),
  unique (organization_id,demand_ref),
  unique (organization_id,vehicle_id,sheet_id,sheet_version,sku_id,demand_ref),
  foreign key (organization_id,vehicle_id,sheet_id,sheet_version)
    references fleet_inspection_sheet_revisions(organization_id,vehicle_id,sheet_id,revision),
  foreign key (organization_id,sku_id) references fleet_own_catalog(organization_id,sku_id)
);
create table fleet_sheet_part_matches (
  organization_id uuid not null,
  vehicle_id uuid not null,
  sheet_id uuid not null,
  sheet_version integer not null,
  line_id uuid not null,
  sku_id uuid not null,
  demand_ref uuid not null,
  basis text not null check(length(btrim(basis)) between 1 and 2000),
  verified_by uuid not null references users(id),
  verified_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,vehicle_id,sheet_id,sheet_version,line_id),
  foreign key (organization_id,vehicle_id,sheet_id,sheet_version,sku_id,demand_ref)
    references fleet_sheet_demand_refs(organization_id,vehicle_id,sheet_id,sheet_version,sku_id,demand_ref)
);
-- Match rows are append-only for that revision. Correction via a new sheet
-- revision and renewed verification. JSON line existence is checked by service.
