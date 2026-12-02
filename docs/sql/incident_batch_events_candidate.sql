-- P12-18 AB candidate, apply after reviewed Y/Z only. Not an active migration.
begin;
create table incident_batch_control.batch_events (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  action text not null check(action in ('owner.incident.batch_journal.v1','owner.incident.batch_terminal.v1')),
  target text not null check(target ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  data jsonb not null check(jsonb_typeof(data)='object'),
  created_at timestamptz not null default clock_timestamp()
);
create index incident_batch_events_history on incident_batch_control.batch_events(action,target,id);
create index incident_batch_events_latest on incident_batch_control.batch_events(action,id desc);
create unique index incident_batch_events_terminal_once on incident_batch_control.batch_events(target)
  where action='owner.incident.batch_terminal.v1';
create unique index incident_batch_events_phase_once on incident_batch_control.batch_events(target,(data->>'phase'))
  where action='owner.incident.batch_journal.v1';
create table incident_batch_control.batch_writer_scope (
  login_name name primary key,login_oid oid not null unique,
  deployment_id uuid not null,owner_id uuid not null
);
revoke all on incident_batch_control.batch_events,incident_batch_control.batch_writer_scope from public;
create function incident_batch_control.deny_batch_event_mutation() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  raise exception 'incident batch events are append only';
end;
$$;
revoke all on function incident_batch_control.deny_batch_event_mutation() from public;
create trigger incident_batch_events_immutable before update or delete or truncate
on incident_batch_control.batch_events for each statement execute function incident_batch_control.deny_batch_event_mutation();

create function incident_batch_control.append_batch_event(
  p_owner uuid,p_action text,p_target text,p_data jsonb,p_session_hash text,p_epoch uuid
) returns table(id text,actor_id text,target text,data jsonb)
language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
  j constant text:='owner.incident.batch_journal.v1';
  t constant text:='owner.incident.batch_terminal.v1';
  deployment uuid;
  a text;
  k text;
  prior incident_batch_control.batch_events%rowtype;
  lane incident_batch_control.batch_events%rowtype;
  ev incident_batch_control.batch_events%rowtype;
  saved incident_batch_control.batch_events%rowtype;
  phase text;
  digest text;
  result_hash text;
begin
  if p_owner is null or p_epoch is null or p_session_hash is null or p_session_hash !~ '^[a-f0-9]{64}$'
    or p_action is null or p_action not in (j,t) or p_target is null
    or p_target !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or p_data is null or jsonb_typeof(p_data)<>'object'
    or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'
    then return; end if;
  select s.deployment_id into deployment from incident_batch_control.batch_writer_scope s
    join pg_catalog.pg_roles r on r.oid=s.login_oid and r.rolname=s.login_name
    where r.rolname=session_user and r.rolcanlogin and not r.rolsuper and s.owner_id=p_owner for share of s;
  if not found then return; end if;
  -- Same ordering as P/R. Existing caller already holds P lock.
  if not pg_catalog.pg_try_advisory_xact_lock(1414679379,18) then return; end if;
  perform 1 from public.users u join public.sessions s on s.user_id=u.id
    where u.id=p_owner and s.token_hash=p_session_hash and s.expires_at>pg_catalog.clock_timestamp()
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.owner_id is null and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s;
  if not found then return; end if;
  k:=incident_batch_control.session_scope_key(deployment,p_owner,p_session_hash);
  if not exists(select 1 from incident_batch_control.read_authority_locked(deployment,p_owner,k,'run') g
    where g.epoch=p_epoch::text and g.active) then return; end if;
  a:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    '["incident-batch-authority-v1","'||p_owner::text||'","'||p_session_hash||'","'||p_epoch::text||'"]','UTF8')),'hex');
  if p_data->>'authorityDigest' is distinct from a then return; end if;
  -- Never treat an existing legacy journal as empty. No automatic import,
  -- fallback or reset; resolve and migrate offline before enabling.
  if exists(select 1 from public.audit_log l where l.action in (j,t)) then return; end if;
  select b.* into prior from incident_batch_control.batch_events b
    where b.action=j and b.target=p_target order by b.id desc limit 1;
  select b.* into lane from incident_batch_control.batch_events b
    where b.action=j order by b.id desc limit 1;
  select b.* into ev from incident_batch_control.batch_events b where b.action=t and b.target=p_target;
  if p_action=j then
    if not (p_data ?& array['requestId','digest','authorityDigest','phase','resultDigest'])
      or p_data-array['requestId','digest','authorityDigest','phase','resultDigest']<>'{}'::jsonb
      or p_data->>'requestId' is distinct from p_target then return; end if;
    phase:=p_data->>'phase';digest:=p_data->>'digest';result_hash:=p_data->>'resultDigest';
    if phase is null or phase not in ('reserved','dispatched','not_dispatched','confirmed')
      or digest is null or digest !~ '^[a-f0-9]{64}$'
      or (phase='confirmed' and (result_hash is null or result_hash !~ '^[a-f0-9]{64}$'))
      or (phase<>'confirmed' and p_data->'resultDigest' is distinct from 'null'::jsonb)
      then return; end if;
    if phase='reserved' then
      if prior.id is not null or ev.id is not null
        or (lane.id is not null and lane.data->>'phase' not in ('confirmed','not_dispatched')) then return; end if;
    else
      if prior.id is null or lane.id is distinct from prior.id or prior.actor_id is distinct from p_owner
        or prior.data->>'digest' is distinct from digest or prior.data->>'authorityDigest' is distinct from a
        then return; end if;
      if phase in ('dispatched','not_dispatched') then
        if prior.data->>'phase' is distinct from 'reserved' or ev.id is not null then return; end if;
      else
        if prior.data->>'phase' is distinct from 'dispatched' or ev.id is null
          or ev.actor_id is distinct from p_owner or ev.data->>'authorityDigest' is distinct from a
          or ev.data->>'requestDigest' is distinct from digest or ev.data->>'resultDigest' is distinct from result_hash
          then return; end if;
      end if;
    end if;
  else
    if not (p_data ?& array['input','authorityDigest','requestDigest','resultDigest','page'])
      or p_data-array['input','authorityDigest','requestDigest','resultDigest','page']<>'{}'::jsonb
      or jsonb_typeof(p_data->'input') is distinct from 'object' or jsonb_typeof(p_data->'page') is distinct from 'object'
      or p_data->'input'->>'requestId' is distinct from p_target
      or p_data->>'resultDigest' is null or p_data->>'resultDigest' !~ '^[a-f0-9]{64}$'
      or prior.id is null or lane.id is distinct from prior.id or prior.actor_id is distinct from p_owner
      or prior.data->>'phase' is distinct from 'dispatched'
      or prior.data->>'authorityDigest' is distinct from a
      or prior.data->>'digest' is distinct from p_data->>'requestDigest' or ev.id is not null
      then return; end if;
  end if;
  insert into incident_batch_control.batch_events(actor_id,action,target,data)
    values(p_owner,p_action,p_target,p_data) returning * into saved;
  return query select saved.id::text,saved.actor_id::text,saved.target,saved.data;
end;
$$;
revoke all on function incident_batch_control.append_batch_event(uuid,text,text,jsonb,text,uuid) from public;
-- Provision NOLOGIN control owner and exact runtime principal. Runtime
-- SELECT batch_events and EXECUTE append_batch_event only (plus Y reader).
-- No INSERT/UPDATE/DELETE/TRUNCATE, no sequence grants/ownership, no ability
-- to disable triggers. Registry maintained separately. Never grant writer
-- function to normal app roles or operator. Control owner must have minimal
-- read/row-lock privileges on users/sessions and legacy audit_log.
commit;
