-- P12-03: private observations recorded under an earlier scope cannot be
-- newly disclosed. Keep the receipt and exact idempotency key intact.
alter table road_connectivity_notes add column if not exists share_blocked boolean not null default false;
-- Historical scope cannot be reconstructed from current rows. Fail closed.
update road_connectivity_notes set share_blocked=true where not share_blocked;
update road_connectivity_sharing set revoked_at=clock_timestamp() where revoked_at is null;
create index if not exists road_notes_shareable_author_idx
  on road_connectivity_notes(account_id) where not share_blocked;

-- Preserve the existing reassignment trigger name; expand its scope.
create or replace function traksos_revoke_road_sharing_on_reassignment()
returns trigger language plpgsql as $$
begin
  if old.performer_id is distinct from new.performer_id
    or old.client_id is distinct from new.client_id
    or old.created_by is distinct from new.created_by
    or old.vehicle_id is distinct from new.vehicle_id
    or old.service is distinct from new.service
    or (old.status in ('accepted','en_route','arrived','working','awaiting_confirmation')
      and new.status not in ('accepted','en_route','arrived','working','awaiting_confirmation')) then
    update road_connectivity_sharing set revoked_at=clock_timestamp()
      where order_id=new.id and revoked_at is null;
  end if;
  -- First assignment from NULL is permitted: the author may report before dispatch.
  if (old.performer_id is not null and old.performer_id is distinct from new.performer_id)
    or old.client_id is distinct from new.client_id
    or old.created_by is distinct from new.created_by
    or old.vehicle_id is distinct from new.vehicle_id
    or old.service is distinct from new.service
    or (old.status in ('awaiting_owner','searching','accepted','en_route','arrived','working','awaiting_confirmation','no_performer')
      and new.status not in ('awaiting_owner','searching','accepted','en_route','arrived','working','awaiting_confirmation','no_performer')) then
    update road_connectivity_notes set share_blocked=true
      where order_id=new.id and not share_blocked;
  end if;
  return new;
end;
$$;
drop trigger if exists traksos_revoke_road_sharing_on_reassignment on orders;
create trigger traksos_revoke_road_sharing_on_reassignment
  after update of performer_id,client_id,created_by,vehicle_id,service,status on orders
  for each row execute function traksos_revoke_road_sharing_on_reassignment();

-- Conservative invalidation on any change to an authority-bearing user field.
-- Both author and recipient are relevant; unrelated profile edits are not.
create or replace function traksos_revoke_road_sharing_on_user_authority()
returns trigger language plpgsql as $$
begin
  if old.roles is distinct from new.roles
    or old.owner_id is distinct from new.owner_id
    or old.status is distinct from new.status
    or old.deleted_at is distinct from new.deleted_at
    or old.admin_preview_until is distinct from new.admin_preview_until then
    update road_connectivity_sharing set revoked_at=clock_timestamp()
      where revoked_at is null and (account_id=old.id or performer_id=old.id);
    update road_connectivity_notes set share_blocked=true
      where account_id=old.id and not share_blocked;
  end if;
  return new;
end;
$$;
drop trigger if exists traksos_revoke_road_sharing_on_user_authority on users;
create trigger traksos_revoke_road_sharing_on_user_authority
  after update of roles,owner_id,status,deleted_at,admin_preview_until on users
  for each row execute function traksos_revoke_road_sharing_on_user_authority();

create or replace function traksos_revoke_road_sharing_on_performer_authority()
returns trigger language plpgsql as $$
begin
  if tg_op='DELETE' then
    update road_connectivity_sharing set revoked_at=clock_timestamp()
      where performer_id=old.user_id and revoked_at is null;
    return old;
  end if;
  if old.user_id is distinct from new.user_id
    or old.kind is distinct from new.kind
    or old.verification is distinct from new.verification then
    update road_connectivity_sharing set revoked_at=clock_timestamp()
      where performer_id=old.user_id and revoked_at is null;
  end if;
  return new;
end;
$$;
drop trigger if exists traksos_revoke_road_sharing_on_performer_authority on performer_profiles;
create trigger traksos_revoke_road_sharing_on_performer_authority
  after update of user_id,kind,verification or delete on performer_profiles
  for each row execute function traksos_revoke_road_sharing_on_performer_authority();

-- Exact vehicle scope, plus legacy orders without vehicle_id where the
-- previous driver could have qualified through this owner/vehicle link.
create or replace function traksos_revoke_road_sharing_on_vehicle_authority()
returns trigger language plpgsql as $$
declare owner_changed boolean;
begin
  if tg_op='DELETE' then
    owner_changed:=true;
  else
    owner_changed:=old.owner_id is distinct from new.owner_id;
    if not owner_changed and old.driver_id is not distinct from new.driver_id then
      return new;
    end if;
  end if;
  update road_connectivity_sharing s set revoked_at=clock_timestamp()
    from orders o
    where s.order_id=o.id and s.revoked_at is null
      and ((owner_changed and o.vehicle_id=old.id)
        or (old.driver_id is not null and s.account_id=old.driver_id
          and o.client_id=old.owner_id
          and (o.vehicle_id=old.id or o.vehicle_id is null)));
  update road_connectivity_notes n set share_blocked=true
    from orders o
    where n.order_id=o.id and not n.share_blocked
      and ((owner_changed and o.vehicle_id=old.id)
        or (old.driver_id is not null and n.account_id=old.driver_id
          and o.client_id=old.owner_id
          and (o.vehicle_id=old.id or o.vehicle_id is null)));
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists traksos_revoke_road_sharing_on_vehicle_authority on vehicles;
create trigger traksos_revoke_road_sharing_on_vehicle_authority
  before update of owner_id,driver_id or delete on vehicles
  for each row execute function traksos_revoke_road_sharing_on_vehicle_authority();
