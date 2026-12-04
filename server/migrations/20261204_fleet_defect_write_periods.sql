-- Staged defect-specific binding of independently verified ownership periods.
-- No legal verification, automatic population, or legacy-sheet backfill here.
create table fleet_defect_organization_periods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references fleet_organizations(id),
  owner_id uuid not null references users(id),
  owner_membership_id uuid not null references fleet_organization_memberships(id),
  vehicle_id uuid not null,
  evidence_digest text not null check (evidence_digest ~ '^[0-9a-f]{64}$'),
  started_at timestamptz not null default clock_timestamp(),
  invalidated_at timestamptz,
  check (invalidated_at is null or invalidated_at>=started_at),
  unique (id,organization_id,owner_id,vehicle_id)
);
create unique index fleet_defect_current_period_vehicle on fleet_defect_organization_periods(vehicle_id)
  where invalidated_at is null;
-- A period cannot revive or be reassigned. Retain historical evidence.
create function fleet_defect_period_immutable() returns trigger language plpgsql as $$
begin
  if tg_op='DELETE' then raise exception 'Defect ownership period cannot be deleted'; end if;
  if (new.id,new.organization_id,new.owner_id,new.owner_membership_id,new.vehicle_id,new.evidence_digest,new.started_at)
      is distinct from (old.id,old.organization_id,old.owner_id,old.owner_membership_id,old.vehicle_id,old.evidence_digest,old.started_at)
    or (old.invalidated_at is not null and new.invalidated_at is distinct from old.invalidated_at) then
    raise exception 'Defect ownership period is immutable';
  end if;
  return new;
end; $$;
create trigger fleet_defect_period_immutable_trg before update or delete on fleet_defect_organization_periods
  for each row execute function fleet_defect_period_immutable();
create function fleet_defect_invalidate_period_vehicle() returns trigger language plpgsql as $$
begin
  if tg_op='DELETE' then
    update fleet_defect_organization_periods set invalidated_at=greatest(clock_timestamp(),started_at)
      where vehicle_id=old.id and invalidated_at is null;
    return old;
  end if;
  if old.owner_id is distinct from new.owner_id then
    update fleet_defect_organization_periods set invalidated_at=greatest(clock_timestamp(),started_at)
      where vehicle_id=old.id and invalidated_at is null;
  end if;
  return new;
end; $$;
create trigger fleet_defect_invalidate_period_vehicle_trg after update of owner_id or delete on vehicles
  for each row execute function fleet_defect_invalidate_period_vehicle();
create function fleet_defect_invalidate_period_member() returns trigger language plpgsql as $$
begin
  if old.ended_at is null and new.ended_at is not null then
    update fleet_defect_organization_periods set invalidated_at=greatest(clock_timestamp(),started_at)
      where owner_membership_id=old.id and invalidated_at is null;
  end if;
  return new;
end; $$;
create trigger fleet_defect_invalidate_period_member_trg after update of ended_at on fleet_organization_memberships
  for each row execute function fleet_defect_invalidate_period_member();
alter table fleet_defect_sheets add column organization_period_id uuid,
  add constraint fleet_defect_period_requires_org check (organization_period_id is null or organization_id is not null),
  add constraint fleet_defect_period_scope_fk foreign key (organization_period_id,organization_id,owner_id,vehicle_id)
    references fleet_defect_organization_periods(id,organization_id,owner_id,vehicle_id),
  add constraint fleet_defect_sheet_period_unique unique(id,organization_period_id);
create or replace function fleet_defect_sheet_scope_immutable() returns trigger language plpgsql as $$
begin
  if old.id is distinct from new.id or old.owner_id is distinct from new.owner_id
    or old.vehicle_id is distinct from new.vehicle_id
    or old.organization_id is distinct from new.organization_id
    or old.organization_period_id is distinct from new.organization_period_id then
    raise exception 'fleet defect sheet scope is immutable' using errcode='23514';
  end if;
  return new;
end;
$$;
-- External idempotency namespace is current period + author + request key.
-- The existing legacy revision request_id stays independent; no alteration
-- of historical legacy constraints or reuse of another actor's request.
create table fleet_defect_organization_commands (
  organization_period_id uuid not null,
  actor_id uuid not null references users(id),
  request_id uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  sheet_id uuid not null,
  revision integer not null,
  primary key (organization_period_id,actor_id,request_id),
  foreign key (sheet_id,organization_period_id) references fleet_defect_sheets(id,organization_period_id),
  foreign key (sheet_id,revision) references fleet_defect_sheet_revisions(sheet_id,revision)
);

-- Existing unbound staged permissions are deliberately ineffective after this
-- migration. No automatic transfer to a verified period.
alter table fleet_defect_read_permissions add column organization_period_id uuid
  references fleet_defect_organization_periods(id);
