-- AD candidate only. PostgreSQL 13+, after R/Y/Z/AB/AC. Disposable DB first.
-- Separate pre-provisioned roles: AB NOLOGIN guard owner, AB read runtime,
-- traksos_finance_writer (dedicated trusted signed-verifier process).
-- NO role provisioning or credential changes in this script.
begin;
do $$
begin
  if not exists(select 1 from pg_roles where rolname='traksos_finance_writer'
    and not rolsuper and not rolcreaterole and not rolcreatedb
    and not rolreplication and not rolbypassrls) then
    raise exception 'missing restricted writer role';
  end if;
  if pg_has_role('traksos_finance_runtime','traksos_finance_writer','MEMBER')
     or pg_has_role('traksos_finance_writer','traksos_finance_guard_owner','MEMBER') then
    raise exception 'unsafe writer role membership';
  end if;
end $$;
grant usage on schema traksos_finance_guard to traksos_finance_writer;
grant execute on function traksos_finance_guard.lock_invoice_approval_authority(text,uuid,text,text,text,bigint,timestamptz,timestamptz)
 to traksos_finance_writer;
-- Ownership stays with migration/control-plane roles, never application logins.
revoke all on public.counterparty_invoice_review_grants,public.counterparty_grant_approval_consumptions
 from public,traksos_finance_runtime,traksos_finance_writer;
grant select,insert,update on public.counterparty_invoice_review_grants to traksos_finance_guard_owner;
grant select,insert on public.counterparty_grant_approval_consumptions to traksos_finance_guard_owner;

create function traksos_finance_guard.read_invoice_grant(
 p_actor uuid,p_session text,p_payment uuid,p_order uuid,p_scope uuid,p_snapshot text
) returns table(actor_id uuid,session_hash text,payment_id uuid,order_id uuid,scope_id uuid,snapshot_sha256 text,epoch bigint)
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare locked public.counterparty_invoice_review_grants%rowtype;
begin
  select g.* into locked from public.counterparty_invoice_review_grants g
  where g.actor_id=p_actor and g.session_hash=p_session and g.payment_id=p_payment
    and g.order_id=p_order and g.scope_id=p_scope and g.snapshot_sha256=p_snapshot and g.active
  for share of g;
  if not found or locked.expires_at is null or locked.expires_at<=clock_timestamp() then return; end if;
  return query select locked.actor_id,locked.session_hash,locked.payment_id,locked.order_id,
    locked.scope_id,locked.snapshot_sha256,locked.epoch;
end $$;

-- Trust boundary: the isolated writer must verify the actual Ed25519
-- envelope before invoking this function. SQL independently rechecks
-- policy and time but cannot attest that a signature was verified.
create function traksos_finance_guard.consume_invoice_approval(
 p_approval uuid,p_deployment text,p_authority text,p_fingerprint text,p_scope uuid,
 p_action text,p_digest text,p_issued timestamptz,p_expires timestamptz,p_max_ms integer,p_epoch bigint
) returns table(approval_id uuid,command_digest text)
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
  if p_approval is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
    or p_max_ms is null or p_max_ms<1 or p_max_ms>60000
    or p_issued is null or p_expires is null or not isfinite(p_issued) or not isfinite(p_expires)
    or p_expires<=p_issued then return; end if;
  if p_expires-p_issued>p_max_ms*interval '1 millisecond' then return; end if;
  perform 1 from traksos_finance_guard.lock_invoice_approval_authority(
    p_deployment,p_scope,p_action,p_authority,p_fingerprint,p_epoch,p_issued,p_expires);
  if not found then return; end if;
  return query
    insert into public.counterparty_grant_approval_consumptions as c
      (approval_id,deployment,authority_id,key_fingerprint,scope_id,action,command_digest,issued_at,expires_at,authority_epoch)
    select p_approval,p_deployment,p_authority,p_fingerprint,p_scope,p_action,p_digest,p_issued,p_expires,p_epoch
    where p_issued<=clock_timestamp() and p_expires>clock_timestamp()
    on conflict on constraint counterparty_grant_approval_consumptions_pkey do nothing
    returning c.approval_id,c.command_digest;
end $$;

create function traksos_finance_guard.apply_invoice_grant(
 p_actor uuid,p_session text,p_payment uuid,p_order uuid,p_scope uuid,p_snapshot text,
 p_expires timestamptz,p_approval uuid,p_expected bigint,p_next bigint,p_active boolean
) returns table(epoch bigint)
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
  if p_expected is null or p_expected<0 or p_expected=9223372036854775807
    or p_next is null or p_active is null then return; end if;
  if p_next<>p_expected+1 then return; end if;
  if p_active then
    if p_expires is null or not isfinite(p_expires) or p_expires<=clock_timestamp()
       or p_expires>clock_timestamp()+interval '15 minutes' then return; end if;
  elsif p_expected=0 or p_expires is not null then return;
  end if;
  -- AC trigger checks exact same-transaction receipt, target and DB time.
  if p_expected=0 then
    return query insert into public.counterparty_invoice_review_grants as g
      (actor_id,session_hash,payment_id,order_id,scope_id,snapshot_sha256,active,expires_at,approval_id,epoch)
    values(p_actor,p_session,p_payment,p_order,p_scope,p_snapshot,true,p_expires,p_approval,p_next)
    on conflict on constraint counterparty_invoice_review_grants_pkey do nothing returning g.epoch;
  else
    return query update public.counterparty_invoice_review_grants as g
    set order_id=p_order,scope_id=p_scope,snapshot_sha256=p_snapshot,active=p_active,
      expires_at=p_expires,approval_id=p_approval,epoch=p_next,changed_at=clock_timestamp()
    where g.actor_id=p_actor and g.session_hash=p_session and g.payment_id=p_payment
      and g.epoch=p_expected and (p_active or
        (g.order_id=p_order and g.scope_id=p_scope and g.snapshot_sha256=p_snapshot))
    returning g.epoch;
  end if;
end $$;

alter function traksos_finance_guard.read_invoice_grant(uuid,text,uuid,uuid,uuid,text) owner to traksos_finance_guard_owner;
alter function traksos_finance_guard.consume_invoice_approval(uuid,text,text,text,uuid,text,text,timestamptz,timestamptz,integer,bigint) owner to traksos_finance_guard_owner;
alter function traksos_finance_guard.apply_invoice_grant(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,bigint,bigint,boolean) owner to traksos_finance_guard_owner;
revoke all on function traksos_finance_guard.read_invoice_grant(uuid,text,uuid,uuid,uuid,text),
 traksos_finance_guard.consume_invoice_approval(uuid,text,text,text,uuid,text,text,timestamptz,timestamptz,integer,bigint),
 traksos_finance_guard.apply_invoice_grant(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,bigint,bigint,boolean)
 from public,traksos_finance_runtime,traksos_finance_writer;
grant execute on function traksos_finance_guard.read_invoice_grant(uuid,text,uuid,uuid,uuid,text)
 to traksos_finance_runtime,traksos_finance_writer;
grant execute on function traksos_finance_guard.consume_invoice_approval(uuid,text,text,text,uuid,text,text,timestamptz,timestamptz,integer,bigint),
 traksos_finance_guard.apply_invoice_grant(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,bigint,bigint,boolean)
 to traksos_finance_writer;
do $$
declare r text; t regclass;
begin
  foreach r in array array['traksos_finance_runtime','traksos_finance_writer'] loop
    foreach t in array array['public.counterparty_invoice_review_grants'::regclass,
      'public.counterparty_grant_approval_consumptions'::regclass,'public.counterparty_grant_approval_authorities'::regclass] loop
      if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') or
         has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER') then
        raise exception 'unsafe effective table access: % %',r,t;
      end if;
    end loop;
    if has_schema_privilege(r,'traksos_finance_guard','CREATE') then raise exception 'unsafe schema access'; end if;
  end loop;
  if has_function_privilege('traksos_finance_runtime',
    'traksos_finance_guard.consume_invoice_approval(uuid,text,text,text,uuid,text,text,timestamptz,timestamptz,integer,bigint)','EXECUTE')
    or has_function_privilege('traksos_finance_runtime',
    'traksos_finance_guard.apply_invoice_grant(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,bigint,bigint,boolean)','EXECUTE') then
    raise exception 'read runtime must not execute writer functions';
  end if;
end $$;
commit;
-- Independent review of actual login/owner memberships, all alternate paths,
-- and separate process/pool deployment required before activation.
