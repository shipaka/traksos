-- P9-04 / #345: legacy sheets are not organizational history.
-- No backfill and no transfer: a verified organization writer is still gated.
alter table fleet_defect_sheets add column if not exists organization_id uuid;
create index if not exists fleet_defect_sheets_organization_scope_idx
  on fleet_defect_sheets(organization_id,vehicle_id,id) where organization_id is not null;
-- #345 is not yet in main; FK to fleet_organizations and the canonical
-- organization/vehicle ownership interval must be added at the cutover.
-- Prevent accidental reclassification of historical records by UPDATE.
create or replace function fleet_defect_sheet_scope_immutable() returns trigger
language plpgsql as $$
begin
  if old.id is distinct from new.id or old.owner_id is distinct from new.owner_id
    or old.vehicle_id is distinct from new.vehicle_id
    or old.organization_id is distinct from new.organization_id then
    raise exception 'fleet defect sheet scope is immutable' using errcode='23514';
  end if;
  return new;
end;
$$;
drop trigger if exists fleet_defect_sheet_scope_immutable_trg on fleet_defect_sheets;
create trigger fleet_defect_sheet_scope_immutable_trg
  before update on fleet_defect_sheets for each row
  execute function fleet_defect_sheet_scope_immutable();
