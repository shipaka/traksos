-- #345: inert technical-read grants, no financial or legacy fleet permissions.
-- Owner-account bridge is provisional until verified organization/vehicle cutover.
create table fleet_organization_vehicle_scopes (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references fleet_organization_memberships(id),
  vehicle_id uuid not null references vehicles(id),
  legacy_owner_id uuid not null references users(id),
  granted_by uuid not null references users(id),
  granted_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  revoked_by uuid references users(id),
  check (legacy_owner_id=granted_by),
  check ((revoked_at is null and revoked_by is null) or
    (revoked_at is not null and revoked_by is not null and revoked_at>=granted_at))
);
create unique index fleet_vehicle_scope_current
  on fleet_organization_vehicle_scopes(membership_id,vehicle_id)
  where revoked_at is null;
create index fleet_vehicle_scope_history on fleet_organization_vehicle_scopes(membership_id,granted_at desc,id);
