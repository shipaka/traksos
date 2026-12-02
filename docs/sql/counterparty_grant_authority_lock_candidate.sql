-- AB candidate only. Do NOT run against the deployed database.
-- Prerequisites: Z policy table in public; separately provisioned roles:
-- traksos_finance_guard_owner (dedicated NOLOGIN, no role memberships,
-- not the policy table owner), traksos_finance_runtime (restricted runtime).
-- Install as audited migration administrator; no role creation here.
begin;
do $$
begin
  if not exists(select 1 from pg_roles where rolname='traksos_finance_guard_owner'
    and not rolcanlogin and not rolsuper and not rolcreaterole and not rolcreatedb
    and not rolreplication and not rolbypassrls) then
    raise exception 'missing restricted guard owner';
  end if;
  if not exists(select 1 from pg_roles where rolname='traksos_finance_runtime'
    and not rolsuper and not rolcreaterole and not rolcreatedb
    and not rolreplication and not rolbypassrls) then
    raise exception 'missing restricted runtime';
  end if;
  if pg_has_role('traksos_finance_runtime','traksos_finance_guard_owner','MEMBER')
     or exists(select 1 from pg_auth_members m join pg_roles r on r.oid=m.member
        where r.rolname='traksos_finance_guard_owner') then
    raise exception 'unsafe guard role membership';
  end if;
  if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    join pg_roles r on r.oid=c.relowner
    where n.nspname='public' and c.relname='counterparty_grant_approval_authorities'
      and r.rolname in ('traksos_finance_guard_owner','traksos_finance_runtime')) then
    raise exception 'policy owner must be independent';
  end if;
end $$;
create schema traksos_finance_guard authorization traksos_finance_guard_owner;
revoke all on schema traksos_finance_guard from public;
grant usage on schema traksos_finance_guard to traksos_finance_runtime;
grant usage on schema public to traksos_finance_guard_owner;
revoke all on public.counterparty_grant_approval_authorities from public, traksos_finance_runtime;
-- PostgreSQL requires UPDATE on at least one column for SELECT FOR SHARE.
-- Only the isolated NOLOGIN function owner receives this privilege.
grant select on public.counterparty_grant_approval_authorities to traksos_finance_guard_owner;
grant update (enabled) on public.counterparty_grant_approval_authorities to traksos_finance_guard_owner;
create function traksos_finance_guard.lock_invoice_approval_authority(
  p_deployment text,p_scope uuid,p_action text,p_authority text,p_fingerprint text,
  p_epoch bigint,p_issued timestamptz,p_expires timestamptz
) returns table(deployment text,scope_id uuid,action text,authority_id text,key_fingerprint text,authority_epoch bigint)
language plpgsql volatile security definer
set search_path=pg_catalog,pg_temp
as $$
declare
  locked public.counterparty_grant_approval_authorities%rowtype;
  checked_at timestamptz;
begin
  if p_deployment is null or p_deployment !~ '^[A-Za-z0-9._:-]{1,120}$'
     or p_scope is null or p_action is null or p_action not in ('issue','revoke')
     or p_authority is null or p_authority !~ '^[A-Za-z0-9._:-]{1,120}$'
     or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$'
     or p_epoch is null or p_epoch<=0 or p_issued is null or p_expires is null
     or not isfinite(p_issued) or not isfinite(p_expires)
     or p_expires<=p_issued then return; end if;
  if p_expires-p_issued>interval '1 minute' then return; end if;
  select a.* into locked
    from public.counterparty_grant_approval_authorities a
    where a.deployment=p_deployment and a.scope_id=p_scope and a.action=p_action
      and a.authority_id=p_authority and a.key_fingerprint=p_fingerprint
      and a.authority_epoch=p_epoch and a.enabled
    for share of a;
  if not found then return; end if;
  -- Time is sampled after the row lock is acquired, including lock waits.
  checked_at:=clock_timestamp();
  if not isfinite(locked.valid_from) or not isfinite(locked.valid_until)
     or locked.valid_from>p_issued or locked.valid_until<p_expires
     or locked.valid_from>checked_at or locked.valid_until<=checked_at
     or p_issued>checked_at or p_expires<=checked_at then return; end if;
  return query select locked.deployment,locked.scope_id,locked.action,
    locked.authority_id,locked.key_fingerprint,locked.authority_epoch;
end $$;
revoke all on function traksos_finance_guard.lock_invoice_approval_authority(text,uuid,text,text,text,bigint,timestamptz,timestamptz) from public;
alter function traksos_finance_guard.lock_invoice_approval_authority(text,uuid,text,text,text,bigint,timestamptz,timestamptz) owner to traksos_finance_guard_owner;
grant execute on function traksos_finance_guard.lock_invoice_approval_authority(text,uuid,text,text,text,bigint,timestamptz,timestamptz) to traksos_finance_runtime;
-- Fail closed if inherited, column-level or ownership privileges still expose the table.
do $$
declare
  relation regclass:='public.counterparty_grant_approval_authorities'::regclass;
begin
  if has_any_column_privilege('traksos_finance_runtime',relation,'SELECT,INSERT,UPDATE,REFERENCES')
     or has_table_privilege('traksos_finance_runtime',relation,'DELETE,TRUNCATE,TRIGGER')
     or has_schema_privilege('traksos_finance_runtime','traksos_finance_guard','CREATE') then
    raise exception 'unsafe effective runtime privileges';
  end if;
end $$;
commit;
-- Only a policy lookup, not a signature verifier or grant issuer. Execution
-- must remain inside the existing grant transaction. No generic SQL endpoint.
-- Verify all actual login roles/memberships, table/schema owners, default ACLs,
-- and absence of alternate privileged paths before enabling composition.
