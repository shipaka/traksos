-- T19 candidate only, after T18, not an active migration.
-- Scoped reconciliation with no raw receipt or control-table SELECT grants.
begin;
create function public.admin_audit_reconcile(
  p_deployment text,p_owner uuid,p_operation uuid,p_expected bigint,p_action text
) returns table(status text,generation text)
language plpgsql stable security definer
set search_path=pg_catalog,pg_temp as $$
declare
  v_previous bigint;
  v_new bigint;
  v_current bigint;
  v_action text;
  v_writer text;
begin
  if p_deployment is null or p_owner is null or p_operation is null
     or p_expected is null or p_expected<=0 or p_expected>=9223372036854775807
     or p_action is null or p_action not in ('disable_audit','invalidate_grants')
     or pg_catalog.pg_is_in_recovery() then
    raise exception 'audit reconciliation unavailable' using errcode='22023';
  end if;
  -- STABLE function reads a single calling-statement snapshot. No row locks
  -- or writes; concurrent revocation after that snapshot is not fenced.
  if not exists (
    select 1 from public.admin_audit_revoker_binding b
    where b.login_name=session_user
      and b.login_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled
  ) then
    raise exception 'audit reconciliation unavailable' using errcode='42501';
  end if;
  select r.previous_generation,r.new_generation,c.generation,r.action,r.control_role
    into v_previous,v_new,v_current,v_action,v_writer
    from public.admin_audit_control_receipt r
    join public.admin_audit_control c on c.deployment=r.deployment and c.owner_id=r.owner_id
    where r.deployment=p_deployment and r.owner_id=p_owner and r.operation_id=p_operation;
  if not found then
    return query select 'unresolved'::text,null::text;
  elsif v_previous is distinct from p_expected or v_new is distinct from p_expected+1
     or v_action is distinct from p_action or v_writer is distinct from session_user::text then
    return query select 'conflict'::text,null::text;
  elsif v_current is null or v_current<v_new then
    return query select 'unavailable'::text,null::text;
  else
    return query select 'confirmed'::text,v_new::text;
  end if;
end;
$$;
revoke all on function public.admin_audit_reconcile(text,uuid,uuid,bigint,text) from public;
commit;
-- Separate NOLOGIN non-superuser function owner with SELECT only on the
-- three scoped tables; no table ownership, write or DDL rights.
-- Grant EXECUTE only to provisioned offline login after privilege review;
-- revoke direct/inherited SELECT on control, receipt and binding tables
-- from that login. Runtime/publisher permissions are separate.
-- A former or renamed login is intentionally unable to reconcile via this
-- API. Use separately authorized recovery, not a bypass or blind retry.
