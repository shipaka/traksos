-- P12-01 T7: CANDIDATE ONLY. Not an active migration.
-- Requires planned exclusive maintenance window, backups, compatibility,
-- privileges, load and PostgreSQL concurrency review. Never run on VPS yet.
begin;
lock table orders, users, performer_profiles in access exclusive mode;
create sequence order_location_revision_seq as bigint minvalue 1
  maxvalue 9223372036854775807 start with 1 increment by 1 no cycle cache 1;

alter table orders add column location_guard_revision bigint;
alter table users add column location_guard_revision bigint;
alter table performer_profiles add column location_guard_revision bigint;
update orders set location_guard_revision=nextval('order_location_revision_seq');
update users set location_guard_revision=nextval('order_location_revision_seq');
update performer_profiles set location_guard_revision=nextval('order_location_revision_seq');
alter table orders alter column location_guard_revision set not null;
alter table users alter column location_guard_revision set not null;
alter table performer_profiles alter column location_guard_revision set not null;
alter table orders add check (location_guard_revision>0);
alter table users add check (location_guard_revision>0);
alter table performer_profiles add check (location_guard_revision>0);

-- Every INSERT and every actual relevant change takes a fresh sequence
-- value. Explicit attempts to restore a prior revision are overwritten.
-- Compare JSONB row shape conservatively, including future fields.
-- Only reviewed non-authority heartbeat / position fields are excluded.
create function bump_order_location_guard_revision() returns trigger
language plpgsql as $$
declare
  ignored text[] := array['location_guard_revision'];
begin
  if TG_OP = 'INSERT' then
    NEW.location_guard_revision := nextval('order_location_revision_seq');
    return NEW;
  end if;
  if TG_TABLE_NAME = 'users' then
    ignored := ignored || array['last_seen_at'];
  elsif TG_TABLE_NAME = 'performer_profiles' then
    ignored := ignored || array['lat','lng','location_at','updated_at'];
  end if;
  if (to_jsonb(NEW)-ignored) is distinct from (to_jsonb(OLD)-ignored) then
    NEW.location_guard_revision := nextval('order_location_revision_seq');
    if NEW.location_guard_revision <= OLD.location_guard_revision then
      raise exception 'location_guard_revision_not_forward';
    end if;
  else
    NEW.location_guard_revision := OLD.location_guard_revision;
  end if;
  return NEW;
end;
$$;

create trigger orders_location_guard_revision
  before insert or update on orders for each row execute function bump_order_location_guard_revision();
create trigger users_location_guard_revision
  before insert or update on users for each row execute function bump_order_location_guard_revision();
create trigger profiles_location_guard_revision
  before insert or update on performer_profiles for each row execute function bump_order_location_guard_revision();
commit;
-- Deployment prerequisites: qualify schema/search_path and define runtime
-- privileges; no setval/restart/cycle, trigger bypass or restore of active
-- proposals after backup rollback. Sequence order is per-row under locks,
-- NOT global commit order. Gaps after rollback are intentional.
-- Session deletion/expiry, membership elsewhere, settings/tariff changes,
-- dependent inserts and payment writers need additional fences.
