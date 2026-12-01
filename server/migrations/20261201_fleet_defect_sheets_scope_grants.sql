-- Staged #345 integration. No default capability or migration of existing data.
create table fleet_defect_read_grants (
  id uuid primary key default gen_random_uuid(),
  vehicle_scope_id uuid not null references fleet_organization_vehicle_scopes(id),
  granted_by uuid not null references users(id),
  granted_at timestamptz not null default clock_timestamp(),
  revoked_by uuid references users(id),
  revoked_at timestamptz,
  check ((revoked_by is null and revoked_at is null) or
    (revoked_by is not null and revoked_at is not null and revoked_at>=granted_at))
);
create unique index fleet_defect_read_grants_active
  on fleet_defect_read_grants(vehicle_scope_id) where revoked_at is null;
alter table fleet_defect_sheets add constraint fleet_defect_sheet_org_fk
  foreign key (organization_id) references fleet_organizations(id);
