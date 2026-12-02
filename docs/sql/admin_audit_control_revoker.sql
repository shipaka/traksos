-- T18 candidate, after T15/T16 SQL, not an active migration.
-- Requires the reviewed control tables in public and a separate NOLOGIN,
-- non-superuser function owner with only required table privileges.
-- Supersedes T16's proposed direct UPDATE/INSERT grants to the offline login.
begin;
create table public.admin_audit_revoker_binding (
  login_name name primary key,
  login_oid oid not null unique,
  deployment text not null references public.admin_audit_control(deployment),
  owner_id uuid not null,
  enabled boolean not null default false
);
revoke all on public.admin_audit_revoker_binding from public;

create function public.admin_audit_revoke(
  p_deployment text,p_owner uuid,p_operation uuid,p_expected bigint,p_action text
) returns table(generation text,operation_id text)
language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
declare
  v_generation bigint;
  v_enabled boolean;
  v_next bigint;
begin
  if p_deployment is null or p_owner is null or p_operation is null
     or p_expected is null or p_expected<=0 or p_expected>=9223372036854775807
     or p_action is null or p_action not in ('disable_audit','invalidate_grants') then
    raise exception 'audit control request rejected' using errcode='22023';
  end if;
  -- Use the authenticated login, not current_user (the definer).
  -- Lock the binding so a concurrent binding revocation serializes with this command.
  perform 1 from public.admin_audit_revoker_binding b
    where b.login_name=session_user and b.login_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled
    for share of b;
  if not found then
    raise exception 'audit control request rejected' using errcode='42501';
  end if;
  select c.generation,c.enabled into v_generation,v_enabled
    from public.admin_audit_control c
    where c.deployment=p_deployment and c.owner_id=p_owner for update;
  if not found or v_generation<>p_expected then
    return;
  end if;
  v_next:=v_generation+1;
  update public.admin_audit_control c
    set generation=v_next,enabled=case when p_action='disable_audit' then false else v_enabled end
    where c.deployment=p_deployment and c.owner_id=p_owner and c.generation=v_generation;
  if not found then
    raise exception 'audit control update rejected';
  end if;
  insert into public.admin_audit_control_receipt
    (deployment,operation_id,owner_id,previous_generation,new_generation,action,control_role)
    values(p_deployment,p_operation,p_owner,v_generation,v_next,p_action,session_user::text);
  -- Unique receipt constraints cause the entire statement/transaction to fail
  -- on replay; no exception handler may swallow the error after updating.
  return query select v_next::text,p_operation::text;
end;
$$;
revoke all on function public.admin_audit_revoke(text,uuid,uuid,bigint,text) from public;
commit;
-- Before any activation: transfer function ownership to a dedicated NOLOGIN
-- role, configure its narrow SELECT/UPDATE and INSERT privileges (including
-- UPDATE on at least one binding column for FOR SHARE), and provision the
-- binding via a separate trusted administrator. Only then grant EXECUTE to
-- the dedicated login. Revoke its direct and inherited write/DDL privileges
-- on all control/receipt/binding/key tables. Reconciliation SELECT is separate.
-- Validate effective privileges, schema ownership, role membership, absence
-- of untrusted triggers, and actual deployment on a disposable PG instance.
