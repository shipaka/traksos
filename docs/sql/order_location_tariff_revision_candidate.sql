-- P12-01 T10 CANDIDATE ONLY. Not an active migration.
-- Requires explicit maintenance window and privilege/load review.
begin;
lock table settings in access exclusive mode;
create sequence order_location_tariff_revision_seq as bigint minvalue 1
  maxvalue 9223372036854775807 start with 1 increment by 1 no cycle cache 1;
alter table settings add column location_tariff_revision bigint;
update settings set location_tariff_revision=nextval('order_location_tariff_revision_seq');
alter table settings alter column location_tariff_revision set not null;
alter table settings add check (location_tariff_revision>0);
create function bump_order_location_tariff_revision() returns trigger
language plpgsql as $$
begin
  if TG_OP='INSERT' then
    NEW.location_tariff_revision:=nextval('order_location_tariff_revision_seq');
  else
    -- Conservative: even a no-op settings write invalidates the old quote.
    NEW.location_tariff_revision:=nextval('order_location_tariff_revision_seq');
    if NEW.location_tariff_revision<=OLD.location_tariff_revision then
      raise exception 'location_tariff_revision_not_forward';
    end if;
  end if;
  return NEW;
end;
$$;
create trigger settings_location_tariff_revision
  before insert or update on settings for each row execute function bump_order_location_tariff_revision();
commit;
-- No synthetic pricing row: absent pricing explicitly blocks the reader.
-- Delete/reinsert receives a fresh token. Do not reset the sequence, disable
-- the trigger, or restore old pending quotes after a database rollback.
-- Qualify schema/search_path and define least privilege before activation.
-- All settings writers must use the existing traksos-settings:pricing lock;
-- actual trigger/reader concurrency, direct SQL and restore tests pending.
