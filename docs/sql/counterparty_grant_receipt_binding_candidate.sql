-- AC candidate only, PostgreSQL 13+; install only in a disposable DB first.
-- Requires empty R grant and Z/Y receipt tables plus AB guard schema/roles.
-- This is not a migration of previously issued grants.
begin;
lock table public.counterparty_invoice_review_grants,public.counterparty_grant_approval_consumptions in access exclusive mode;
do $$
begin
  if exists(select 1 from public.counterparty_invoice_review_grants)
     or exists(select 1 from public.counterparty_grant_approval_consumptions) then
    raise exception 'AC requires empty candidate stores; reconcile historical data separately';
  end if;
end $$;
alter table public.counterparty_grant_approval_consumptions add column consumed_xact xid8 not null default pg_current_xact_id();

-- Stamp the actual transaction, never trust caller-provided stamps.
create function traksos_finance_guard.stamp_invoice_receipt() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
begin
  new.consumed_xact:=pg_current_xact_id();
  new.consumed_at:=clock_timestamp();
  if not isfinite(new.issued_at) or not isfinite(new.expires_at)
     or new.issued_at>new.consumed_at or new.expires_at<=new.consumed_at
     or new.expires_at-new.issued_at>interval '1 minute' then
    raise exception 'invalid approval receipt window';
  end if;
  return new;
end $$;
create trigger counterparty_receipt_stamp
before insert on public.counterparty_grant_approval_consumptions
for each row execute function traksos_finance_guard.stamp_invoice_receipt();

-- Match the existing Node JSON.stringify array exactly for the bounded
-- ASCII-only command fields; no jsonb textual formatting dependency.
create function traksos_finance_guard.invoice_grant_digest(
 p_actor uuid,p_session text,p_payment uuid,p_order uuid,p_scope uuid,
 p_snapshot text,p_expected bigint,p_action text,p_expires timestamptz,p_approval uuid
) returns text language plpgsql stable set search_path=pg_catalog,pg_temp as $$
declare
  expiry_json text;
  encoded text;
begin
  if p_actor is null or p_payment is null or p_order is null or p_scope is null
     or p_approval is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
     or p_snapshot is null or p_snapshot !~ '^[a-f0-9]{64}$'
     or p_expected is null or p_expected<0 or p_action is null
     or p_action not in ('issue','revoke') then return null; end if;
  if p_action='issue' then
    if p_expires is null or not isfinite(p_expires)
       or date_trunc('milliseconds',p_expires)<>p_expires
       or extract(year from p_expires at time zone 'UTC') not between 1 and 9999 then return null; end if;
    expiry_json:=to_json(to_char(p_expires at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text;
  else
    if p_expires is not null or p_expected=0 then return null; end if;
    expiry_json:='null';
  end if;
  encoded:='['||array_to_string(array[
    to_json('traksos-invoice-grant-command-v1'::text)::text,
    to_json(p_actor::text)::text,to_json(p_session)::text,to_json(p_payment::text)::text,
    to_json(p_order::text)::text,to_json(p_scope::text)::text,to_json(p_snapshot)::text,
    to_json('tochka-invoice:'||p_payment::text)::text,to_json(p_expected::text)::text,
    to_json(p_action)::text,expiry_json,to_json(p_approval::text)::text
  ],',')||']';
  return encode(sha256(convert_to(encoded,'UTF8')),'hex');
end $$;

-- Existing generation/identity trigger remains in place. This additional
-- trigger binds the resulting mutation to its own newly consumed receipt.
create function traksos_finance_guard.bind_invoice_grant_receipt() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  prior_epoch bigint;
  operation text;
  expected_digest text;
  receipt public.counterparty_grant_approval_consumptions%rowtype;
  checked_at timestamptz;
begin
  if tg_op='INSERT' then prior_epoch:=0; else prior_epoch:=old.epoch; end if;
  operation:=case when new.active then 'issue' else 'revoke' end;
  expected_digest:=traksos_finance_guard.invoice_grant_digest(new.actor_id,new.session_hash,
    new.payment_id,new.order_id,new.scope_id,new.snapshot_sha256,prior_epoch,operation,new.expires_at,new.approval_id);
  if expected_digest is null then raise exception 'invalid grant receipt command'; end if;
  if tg_op='UPDATE' and not new.active and
     (new.order_id is distinct from old.order_id or new.scope_id is distinct from old.scope_id
      or new.snapshot_sha256 is distinct from old.snapshot_sha256) then
    raise exception 'revoke target changed';
  end if;
  select a.* into receipt from public.counterparty_grant_approval_consumptions a
    where a.approval_id=new.approval_id;
  if not found then raise exception 'matching grant receipt required'; end if;
  checked_at:=clock_timestamp();
  if receipt.consumed_xact<>pg_current_xact_id() or receipt.scope_id<>new.scope_id
     or receipt.action<>operation or receipt.command_digest<>expected_digest
     or receipt.issued_at>checked_at or receipt.expires_at<=checked_at then
    raise exception 'matching current grant receipt required';
  end if;
  if new.active and (new.expires_at<=checked_at or new.expires_at>checked_at+interval '15 minutes') then
    raise exception 'grant expiry outside permitted window';
  end if;
  return new;
end $$;
grant select on public.counterparty_grant_approval_consumptions to traksos_finance_guard_owner;
alter function traksos_finance_guard.bind_invoice_grant_receipt() owner to traksos_finance_guard_owner;
alter function traksos_finance_guard.invoice_grant_digest(uuid,text,uuid,uuid,uuid,text,bigint,text,timestamptz,uuid)
 owner to traksos_finance_guard_owner;
revoke all on function traksos_finance_guard.bind_invoice_grant_receipt(),
 traksos_finance_guard.invoice_grant_digest(uuid,text,uuid,uuid,uuid,text,bigint,text,timestamptz,uuid),
 traksos_finance_guard.stamp_invoice_receipt() from public;
create trigger counterparty_grant_receipt_binding
before insert or update on public.counterparty_invoice_review_grants
for each row execute function traksos_finance_guard.bind_invoice_grant_receipt();
alter table public.counterparty_invoice_review_grants
 add constraint counterparty_grant_current_receipt_fk foreign key(approval_id)
 references public.counterparty_grant_approval_consumptions(approval_id);
alter table public.counterparty_invoice_review_grants
 add constraint counterparty_grant_current_receipt_unique unique(approval_id);

-- Preserve grant tombstones even for a normal TRUNCATE attempt.
create function traksos_finance_guard.invoice_grant_no_truncate() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
begin raise exception 'grant tombstone truncation prohibited'; end $$;
revoke all on function traksos_finance_guard.invoice_grant_no_truncate() from public;
create trigger counterparty_grant_no_truncate
before truncate on public.counterparty_invoice_review_grants
for each statement execute function traksos_finance_guard.invoice_grant_no_truncate();
commit;
-- A matching receipt is NOT cryptographic proof if a privileged writer can
-- fabricate receipts. Protected write/ownership roles are a separate gate.
-- Transaction identity is local to this DB lineage; restore/clone must never
-- reactivate old decisions. No claim of atomic commit-time expiry.
