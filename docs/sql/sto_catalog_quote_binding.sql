-- INACTIVE candidate. Apply only with coordinated revision service cutover.
alter table sto_repair_revisions
  add column catalog_quote_payload text,
  add column catalog_quote_fingerprint text,
  add constraint sto_catalog_quote_pair check (
    (catalog_quote_payload is null and catalog_quote_fingerprint is null) or
    (catalog_quote_payload is not null and catalog_quote_fingerprint is not null
      and octet_length(catalog_quote_payload) between 2 and 262144
      and catalog_quote_fingerprint ~ '^[0-9a-f]{64}$')
  );
alter table sto_repair_revision_decisions
  add column catalog_quote_fingerprint text,
  add constraint sto_catalog_decision_fingerprint check (
    catalog_quote_fingerprint is null or
    (decision in ('accepted','rejected') and catalog_quote_fingerprint ~ '^[0-9a-f]{64}$')
  );

-- Bound estimates cannot be retrofitted or altered; retention/delete policy
-- and least-privilege grants must be reviewed separately.
create function sto_catalog_revision_immutable() returns trigger language plpgsql as $$
begin
  if (old.catalog_quote_fingerprint is not null and new is distinct from old)
     or (old.catalog_quote_fingerprint is null and new.catalog_quote_fingerprint is not null) then
    raise exception 'catalog estimate is immutable';
  end if;
  return new;
end $$;
create trigger sto_catalog_revision_immutable
  before update on sto_repair_revisions for each row execute function sto_catalog_revision_immutable();

-- Prevent version-only legacy accept/reject for bound estimates, even if an
-- old handler is accidentally invoked. Does not itself prove payer authority.
create function sto_catalog_decision_guard() returns trigger language plpgsql as $$
declare expected text;
begin
  if tg_op = 'UPDATE' then
    if old.catalog_quote_fingerprint is not null and new is distinct from old then
      raise exception 'catalog decision is immutable';
    end if;
  end if;
  select catalog_quote_fingerprint into expected from sto_repair_revisions
    where booking_id=new.booking_id and version=new.version;
  if not found then raise exception 'estimate revision missing'; end if;
  if new.decision in ('accepted','rejected') then
    if new.catalog_quote_fingerprint is distinct from expected then
      raise exception 'catalog estimate decision binding mismatch';
    end if;
  elsif new.catalog_quote_fingerprint is not null then
    raise exception 'unexpected catalog estimate decision fingerprint';
  end if;
  return new;
end $$;
create trigger sto_catalog_decision_guard
  before insert or update on sto_repair_revision_decisions for each row execute function sto_catalog_decision_guard();

-- Until an explicit itemized final-work approval is implemented, a catalog
-- revision must not enter the legacy final-report or final-approval path.
-- Install together with the columns, even when old workers still exist.
create function sto_catalog_final_disabled() returns trigger language plpgsql as $$
begin
  if exists(select 1 from sto_repair_revisions
    where booking_id=new.booking_id and version=new.version
      and catalog_quote_fingerprint is not null) then
    raise exception 'catalog estimate final approval not enabled';
  end if;
  return new;
end $$;
create trigger sto_catalog_final_report_disabled
  before insert or update on sto_repair_final_reports for each row execute function sto_catalog_final_disabled();
create trigger sto_catalog_final_approval_disabled
  before insert or update on sto_repair_final_approvals for each row execute function sto_catalog_final_disabled();

-- Provisional policy: a catalog-backed stream cannot silently revert to
-- a totals-only estimate. Existing booking lock serializes with submit().
create function sto_catalog_no_legacy_successor() returns trigger language plpgsql as $$
declare previous_fingerprint text;
begin
  perform id from service_bookings where id=new.booking_id for update;
  select catalog_quote_fingerprint into previous_fingerprint
    from sto_repair_revisions where booking_id=new.booking_id order by version desc limit 1;
  if previous_fingerprint is not null and new.catalog_quote_fingerprint is null then
    raise exception 'catalog estimate requires catalog successor';
  end if;
  return new;
end $$;
create trigger sto_catalog_no_legacy_successor
  before insert on sto_repair_revisions for each row execute function sto_catalog_no_legacy_successor();
