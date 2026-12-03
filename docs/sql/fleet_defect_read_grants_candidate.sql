-- INACTIVE candidate. Apply only after explicit approval and isolated PG acceptance.
-- Separate read permission, not a second registry of defects or vehicle assignments.
create table fleet_defect_read_grants (
  id uuid primary key,
  revision bigint generated always as identity unique,
  organization_id uuid not null references fleet_organizations(id),
  membership_id uuid not null references fleet_organization_memberships(id),
  owner_membership_id uuid not null references fleet_organization_memberships(id),
  actor_id uuid not null references users(id),
  owner_id uuid not null references users(id),
  audience text not null check (audience in ('owner','mechanic')),
  issued_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  end_reason text,
  ended_by uuid references users(id),
  check (audience<>'owner' or (actor_id=owner_id and membership_id=owner_membership_id)),
  check ((ended_at is null and end_reason is null and ended_by is null) or
    (ended_at is not null and ended_at>=issued_at and
     ((end_reason in ('revoked','replaced') and ended_by=owner_id and ended_by is not null) or
      (end_reason in ('vehicle_changed','account_changed','membership_changed','scope_changed') and ended_by is null))
     and end_reason is not null))
);
create index fleet_defect_read_grant_history on fleet_defect_read_grants(membership_id,revision desc);
create unique index fleet_defect_read_grant_current on fleet_defect_read_grants(membership_id) where ended_at is null;
create table fleet_defect_read_grant_vehicles (
  grant_id uuid not null references fleet_defect_read_grants(id),
  vehicle_id uuid not null, -- retain historical ID; never cascade on vehicle deletion
  scope_id uuid references fleet_organization_vehicle_scopes(id),
  primary key(grant_id,vehicle_id)
);
create index fleet_defect_read_grant_vehicle_idx on fleet_defect_read_grant_vehicles(vehicle_id,grant_id);
create index fleet_defect_read_grant_scope_idx on fleet_defect_read_grant_vehicles(scope_id,grant_id);
create index fleet_defect_read_grant_actor_idx on fleet_defect_read_grants(actor_id) where ended_at is null;
create index fleet_defect_read_grant_owner_idx on fleet_defect_read_grants(owner_id) where ended_at is null;
-- A new immutable grant ID is the grant-local ownership/read generation.
-- Retire whole grants, never revive them when ownership/eligibility returns.
create function fleet_defect_read_retire_vehicle() returns trigger language plpgsql as $$
begin
  update fleet_defect_read_grants g set ended_at=greatest(clock_timestamp(),g.issued_at),end_reason='vehicle_changed'
    where g.ended_at is null and exists(select 1 from fleet_defect_read_grant_vehicles v
      where v.grant_id=g.id and v.vehicle_id=old.id);
  if TG_OP='DELETE' then return old; end if;
  return new;
end; $$;
create trigger fleet_defect_read_vehicle_transfer after update of owner_id on vehicles
  for each row when (old.owner_id is distinct from new.owner_id) execute function fleet_defect_read_retire_vehicle();
create trigger fleet_defect_read_vehicle_delete after delete on vehicles
  for each row execute function fleet_defect_read_retire_vehicle();
create function fleet_defect_read_retire_account() returns trigger language plpgsql as $$
begin
  update fleet_defect_read_grants g set ended_at=greatest(clock_timestamp(),g.issued_at),end_reason='account_changed'
    where g.ended_at is null and (g.actor_id=old.id or g.owner_id=old.id);
  return new;
end; $$;
create trigger fleet_defect_read_account_change after update of roles,status,owner_id,deleted_at,delete_requested_at,admin_preview_until on users
  for each row when (old.roles is distinct from new.roles or old.status is distinct from new.status or
    old.owner_id is distinct from new.owner_id or old.deleted_at is distinct from new.deleted_at or
    old.delete_requested_at is distinct from new.delete_requested_at or old.admin_preview_until is distinct from new.admin_preview_until)
  execute function fleet_defect_read_retire_account();
create function fleet_defect_read_retire_membership() returns trigger language plpgsql as $$
begin
  update fleet_defect_read_grants g set ended_at=greatest(clock_timestamp(),g.issued_at),end_reason='membership_changed'
    where g.ended_at is null and (g.membership_id=old.id or g.owner_membership_id=old.id);
  return new;
end; $$;
create trigger fleet_defect_read_membership_change after update of organization_id,user_id,member_role,ended_at on fleet_organization_memberships
  for each row when (old.organization_id is distinct from new.organization_id or old.user_id is distinct from new.user_id or
    old.member_role is distinct from new.member_role or old.ended_at is distinct from new.ended_at)
  execute function fleet_defect_read_retire_membership();
create function fleet_defect_read_retire_scope() returns trigger language plpgsql as $$
begin
  update fleet_defect_read_grants g set ended_at=greatest(clock_timestamp(),g.issued_at),end_reason='scope_changed'
    where g.ended_at is null and exists(select 1 from fleet_defect_read_grant_vehicles v where v.grant_id=g.id and v.scope_id=old.id);
  return new;
end; $$;
create trigger fleet_defect_read_scope_change after update of membership_id,vehicle_id,legacy_owner_id,revoked_at,invalidated_at on fleet_organization_vehicle_scopes
  for each row when (old.membership_id is distinct from new.membership_id or old.vehicle_id is distinct from new.vehicle_id or
    old.legacy_owner_id is distinct from new.legacy_owner_id or old.revoked_at is distinct from new.revoked_at or
    old.invalidated_at is distinct from new.invalidated_at)
  execute function fleet_defect_read_retire_scope();
-- Before activation: dedicated writer/reader grants, immutable identity/children,
-- no truncate/delete/revival, trigger role privileges, retention and lock testing.

-- Retire previously issued owner grants when the cohort grows, not only
-- when an included vehicle leaves. Prevent ABA: add then remove.
create function fleet_defect_read_retire_new_vehicle() returns trigger language plpgsql as $$
begin
  update fleet_defect_read_grants g set ended_at=greatest(clock_timestamp(),g.issued_at),end_reason='vehicle_changed'
    where g.ended_at is null and g.audience='owner' and g.owner_id=new.owner_id;
  return new;
end; $$;
create trigger fleet_defect_read_vehicle_added after insert on vehicles
  for each row execute function fleet_defect_read_retire_new_vehicle();
create trigger fleet_defect_read_vehicle_received after update of owner_id on vehicles
  for each row when (old.owner_id is distinct from new.owner_id) execute function fleet_defect_read_retire_new_vehicle();
create function fleet_defect_read_retire_new_scope() returns trigger language plpgsql as $$
begin
  update fleet_defect_read_grants g set ended_at=greatest(clock_timestamp(),g.issued_at),end_reason='scope_changed'
    where g.ended_at is null and g.membership_id=new.membership_id;
  return new;
end; $$;
create trigger fleet_defect_read_scope_added after insert on fleet_organization_vehicle_scopes
  for each row when (new.revoked_at is null and new.invalidated_at is null) execute function fleet_defect_read_retire_new_scope();
create function fleet_defect_read_retire_org() returns trigger language plpgsql as $$
begin
  update fleet_defect_read_grants g set ended_at=greatest(clock_timestamp(),g.issued_at),end_reason='membership_changed'
    where g.ended_at is null and g.organization_id=old.id;
  return new;
end; $$;
create trigger fleet_defect_read_org_creator_changed after update of created_by on fleet_organizations
  for each row when (old.created_by is distinct from new.created_by) execute function fleet_defect_read_retire_org();
