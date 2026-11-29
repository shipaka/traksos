-- #345: historical grants never revive when a vehicle returns to its old owner.
-- System invalidation is distinct from a human revocation; no invented actor.
alter table fleet_organization_vehicle_scopes
  add column invalidated_at timestamptz,
  add constraint fleet_scope_invalidation_consistent check (
    invalidated_at is null or (revoked_at is null and invalidated_at>=granted_at)
  );
drop index fleet_vehicle_scope_current;
create unique index fleet_vehicle_scope_current
  on fleet_organization_vehicle_scopes(membership_id,vehicle_id)
  where revoked_at is null and invalidated_at is null;
create index fleet_vehicle_scope_active_vehicle
  on fleet_organization_vehicle_scopes(vehicle_id)
  where revoked_at is null and invalidated_at is null;

create function fleet_invalidate_vehicle_scopes_on_owner_change()
returns trigger language plpgsql as $$
begin
  update fleet_organization_vehicle_scopes
    set invalidated_at=greatest(clock_timestamp(),granted_at)
    where vehicle_id=new.id and revoked_at is null and invalidated_at is null;
  return new;
end;
$$;
create trigger fleet_vehicle_owner_change_invalidate_scopes
  after update of owner_id on vehicles
  for each row when (old.owner_id is distinct from new.owner_id)
  execute function fleet_invalidate_vehicle_scopes_on_owner_change();
