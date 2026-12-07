-- P11-01 D REVIEW CANDIDATE. Not in active migrations.
-- pgcrypto is already installed by 001_init.sql. Review table rewrite, locks,
-- privilege separation, backup/restore and all trigger paths before promotion.
begin;
alter table orders add column customer_parts_scope_nonce uuid not null default gen_random_uuid(),
  add column customer_parts_assignment_nonce uuid not null default gen_random_uuid();
alter table users add column customer_parts_authority_nonce uuid not null default gen_random_uuid();
alter table vehicles add column customer_parts_authority_nonce uuid not null default gen_random_uuid();
alter table performer_profiles add column customer_parts_authority_nonce uuid not null default gen_random_uuid();

create function customer_parts_order_nonce_guard() returns trigger language plpgsql as $$
begin
  if tg_op='INSERT' then
    new.customer_parts_scope_nonce:=gen_random_uuid();
    new.customer_parts_assignment_nonce:=gen_random_uuid();
    return new;
  end if;
  -- Prevent caller-supplied values, even on unrelated updates.
  new.customer_parts_scope_nonce:=old.customer_parts_scope_nonce;
  new.customer_parts_assignment_nonce:=old.customer_parts_assignment_nonce;
  if old.id is distinct from new.id or old.client_id is distinct from new.client_id
    or old.created_by is distinct from new.created_by
    or old.vehicle_id is distinct from new.vehicle_id
    or old.garage_trailer_id is distinct from new.garage_trailer_id
    or old.trailer_snapshot is distinct from new.trailer_snapshot
    or old.service is distinct from new.service
    or (old.status in ('searching','accepted','en_route','arrived','working'))
       is distinct from (new.status in ('searching','accepted','en_route','arrived','working')) then
    new.customer_parts_scope_nonce:=gen_random_uuid();
    new.customer_parts_assignment_nonce:=gen_random_uuid();
  elsif old.performer_id is distinct from new.performer_id
    or (old.status in ('accepted','en_route','arrived','working'))
       is distinct from (new.status in ('accepted','en_route','arrived','working')) then
    new.customer_parts_assignment_nonce:=gen_random_uuid();
  end if;
  return new;
end;
$$;
create trigger customer_parts_order_nonce_guard before insert or update on orders
for each row execute function customer_parts_order_nonce_guard();

create function customer_parts_user_nonce_guard() returns trigger language plpgsql as $$
begin
  if tg_op='INSERT' then
    new.customer_parts_authority_nonce:=gen_random_uuid();
  elsif old.id is distinct from new.id or old.roles is distinct from new.roles
    or old.owner_id is distinct from new.owner_id
    or old.status is distinct from new.status
    or old.deleted_at is distinct from new.deleted_at
    or old.delete_requested_at is distinct from new.delete_requested_at
    or old.admin_preview_until is distinct from new.admin_preview_until then
    new.customer_parts_authority_nonce:=gen_random_uuid();
  else
    new.customer_parts_authority_nonce:=old.customer_parts_authority_nonce;
  end if;
  return new;
end;
$$;
create trigger customer_parts_user_nonce_guard before insert or update on users
for each row execute function customer_parts_user_nonce_guard();

create function customer_parts_vehicle_nonce_guard() returns trigger language plpgsql as $$
begin
  if tg_op='INSERT' then
    new.customer_parts_authority_nonce:=gen_random_uuid();
  elsif old.id is distinct from new.id or old.owner_id is distinct from new.owner_id
    or old.driver_id is distinct from new.driver_id
    or old.brand is distinct from new.brand or old.model is distinct from new.model
    or old.year is distinct from new.year or old.trailer_plate is distinct from new.trailer_plate then
    new.customer_parts_authority_nonce:=gen_random_uuid();
  else
    new.customer_parts_authority_nonce:=old.customer_parts_authority_nonce;
  end if;
  return new;
end;
$$;
create trigger customer_parts_vehicle_nonce_guard before insert or update on vehicles
for each row execute function customer_parts_vehicle_nonce_guard();

create function customer_parts_profile_nonce_guard() returns trigger language plpgsql as $$
begin
  if tg_op='INSERT' then
    new.customer_parts_authority_nonce:=gen_random_uuid();
  elsif old.user_id is distinct from new.user_id or old.kind is distinct from new.kind
    or old.verification is distinct from new.verification then
    new.customer_parts_authority_nonce:=gen_random_uuid();
  else
    new.customer_parts_authority_nonce:=old.customer_parts_authority_nonce;
  end if;
  return new;
end;
$$;
create trigger customer_parts_profile_nonce_guard before insert or update on performer_profiles
for each row execute function customer_parts_profile_nonce_guard();
-- Runtime cannot own tables, alter/disable triggers, set replication role, or
-- restore old nonces. Review existing other BEFORE triggers and replication.
commit;
