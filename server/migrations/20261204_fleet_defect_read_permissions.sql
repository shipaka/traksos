-- Separate explicit, revocable read permission for one technical vehicle grant.
-- Empty on migration. Never automatically granted by technical assignment.
create table fleet_defect_read_permissions (
  id uuid primary key default gen_random_uuid(),
  vehicle_scope_id uuid not null references fleet_organization_vehicle_scopes(id),
  owner_id uuid not null references users(id),
  granted_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  revoked_by uuid references users(id),
  check ((revoked_at is null and revoked_by is null) or
    (revoked_at is not null and revoked_by is not null and revoked_by=owner_id and revoked_at>=granted_at))
);
create unique index fleet_defect_read_permission_current on fleet_defect_read_permissions(vehicle_scope_id)
  where revoked_at is null;
