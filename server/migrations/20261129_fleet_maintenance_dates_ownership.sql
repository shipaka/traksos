-- Proposed conservative policy: owner-confirmed dates belong to one ownership period.
-- Invalidate evidence, never erase or rewrite the recorded date or actor.
alter table fleet_maintenance_date_revisions
  add column invalidated_at timestamptz,
  add constraint fleet_maintenance_date_invalidation_time
    check (invalidated_at is null or invalidated_at >= recorded_at);
create index fleet_maintenance_date_current_idx
  on fleet_maintenance_date_revisions(owner_id,vehicle_id,kind,id desc)
  where vehicle_id is not null and invalidated_at is null;

create function fleet_invalidate_maintenance_dates_on_owner_change()
returns trigger language plpgsql as $$
begin
  update fleet_maintenance_date_revisions
    set invalidated_at=greatest(clock_timestamp(),recorded_at)
    where vehicle_id=new.id and invalidated_at is null;
  return new;
end;
$$;
create trigger fleet_vehicle_owner_change_invalidate_maintenance_dates
  after update of owner_id on vehicles
  for each row when (old.owner_id is distinct from new.owner_id)
  execute function fleet_invalidate_maintenance_dates_on_owner_change();
