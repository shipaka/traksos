-- P12-18 Z, apply only after reviewed Y candidate. No role grants included.
begin;
create table incident_batch_control.operator_scopes (
  login_name name not null,
  login_oid oid not null,
  deployment_id uuid not null,
  owner_id uuid not null,
  can_issue boolean not null,
  can_revoke boolean not null,
  primary key(login_name,login_oid,deployment_id,owner_id)
);
revoke all on incident_batch_control.operator_scopes from public;
create function incident_batch_control.operator_allowed(p_deployment uuid,p_owner uuid,p_issue boolean)
returns boolean language sql volatile security definer set search_path=pg_catalog as $$
  select exists(
    select 1 from incident_batch_control.operator_scopes s join pg_catalog.pg_roles r
      on r.oid=s.login_oid and r.rolname=s.login_name
    where r.rolname=session_user and r.rolcanlogin and not r.rolsuper
      and s.deployment_id=p_deployment and s.owner_id=p_owner
      and case when p_issue then s.can_issue else s.can_revoke end
    for share of s
  );
$$;
revoke all on function incident_batch_control.operator_allowed(uuid,uuid,boolean) from public;
-- Exact byte representation matches Node Y JSON.stringify for validated
-- ASCII UUID and hex values. No raw bearer or session hash stored.
create function incident_batch_control.session_scope_key(p_deployment uuid,p_owner uuid,p_hash text)
returns text language sql immutable strict set search_path=pg_catalog as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    '["incident-batch-authority-scope-v1","'||p_deployment::text||'","'||p_owner::text||'","'||p_hash||'"]','UTF8')),'hex');
$$;
revoke all on function incident_batch_control.session_scope_key(uuid,uuid,text) from public;
create function incident_batch_control.issue_authority(
 p_deployment uuid,p_owner uuid,p_hash text,p_mode text,p_epoch uuid,p_expected uuid,p_ttl integer
) returns table(status text,epoch text)
language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
  k text;
  previous uuid;
  session_until timestamptz;
  observed_at timestamptz;
  deadline timestamptz;
begin
  if p_deployment is null or p_owner is null or p_epoch is null or p_hash is null
    or p_hash !~ '^[a-f0-9]{64}$' or p_mode is null or p_mode not in ('run','receipt')
    or p_ttl is null or p_ttl not between 60 and 86400 or p_epoch=p_expected
    or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'
    then return; end if;
  if not incident_batch_control.operator_allowed(p_deployment,p_owner,true) then return; end if;
  -- Same ordering as Y: live user/session first, authority lock second.
  select s.expires_at into session_until from public.users u join public.sessions s on s.user_id=u.id
    where u.id=p_owner and s.token_hash=p_hash and s.expires_at>pg_catalog.clock_timestamp()
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.owner_id is null and u.roles=array['admin']::text[] and u.admin_preview_until is null
    for share of u,s;
  if not found then return; end if;
  if not pg_catalog.pg_try_advisory_xact_lock(1414679379,184) then return; end if;
  observed_at:=pg_catalog.clock_timestamp();
  deadline:=least(session_until,observed_at+pg_catalog.make_interval(secs=>p_ttl));
  if deadline<observed_at+interval '60 seconds' then return; end if;
  k:=incident_batch_control.session_scope_key(p_deployment,p_owner,p_hash);
  select g.epoch into previous from incident_batch_control.grants g
    where g.deployment_id=p_deployment and g.owner_id=p_owner and g.session_key=k and g.mode=p_mode
    order by g.serial_id desc limit 1;
  if previous is distinct from p_expected then return; end if;
  if exists(select 1 from incident_batch_control.grants g where g.epoch=p_epoch) then return; end if;
  insert into incident_batch_control.grants(epoch,deployment_id,owner_id,session_key,mode,valid_from,valid_until)
    values(p_epoch,p_deployment,p_owner,k,p_mode,observed_at,deadline);
  return query select 'issued'::text,p_epoch::text;
end;
$$;
revoke all on function incident_batch_control.issue_authority(uuid,uuid,text,text,uuid,uuid,integer) from public;
create function incident_batch_control.revoke_authority(
 p_deployment uuid,p_owner uuid,p_hash text,p_mode text,p_epoch uuid
) returns table(status text,epoch text)
language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
  k text;
begin
  if p_deployment is null or p_owner is null or p_epoch is null or p_hash is null
    or p_hash !~ '^[a-f0-9]{64}$' or p_mode is null or p_mode not in ('run','receipt')
    or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'
    then return; end if;
  if not incident_batch_control.operator_allowed(p_deployment,p_owner,false) then return; end if;
  if not pg_catalog.pg_try_advisory_xact_lock(1414679379,184) then return; end if;
  k:=incident_batch_control.session_scope_key(p_deployment,p_owner,p_hash);
  -- Revocation remains possible for an expired or deleted session; exact
  -- historical scope is mandatory and no user lock is taken after this fence.
  if not exists(select 1 from incident_batch_control.grants g where g.epoch=p_epoch
    and g.deployment_id=p_deployment and g.owner_id=p_owner and g.session_key=k and g.mode=p_mode)
    then return; end if;
  if exists(select 1 from incident_batch_control.revocations r where r.epoch=p_epoch) then
    return query select 'already_revoked'::text,p_epoch::text; return;
  end if;
  insert into incident_batch_control.revocations(epoch) values(p_epoch);
  return query select 'revoked'::text,p_epoch::text;
end;
$$;
revoke all on function incident_batch_control.revoke_authority(uuid,uuid,text,text,uuid) from public;
-- Independent provisioning: control owner NOLOGIN; operator only USAGE and
-- exact EXECUTE issue/revoke as applicable; runtime only Y reader EXECUTE.
-- No direct DML, helper EXECUTE, role inheritance, table ownership, or
-- sequence grants to either login. Scope registry writable only by a separate
-- reviewed provisioning principal. Remove old direct INSERT grants if present.
commit;
