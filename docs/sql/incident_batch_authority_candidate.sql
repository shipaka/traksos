-- P12-18 Y candidate ONLY. Provision restricted NOLOGIN control owner and
-- independent operator/runtime principals before review; do not auto-migrate.
begin;
create schema incident_batch_control;
revoke all on schema incident_batch_control from public;
create table incident_batch_control.grants (
  serial_id bigint generated always as identity primary key,
  epoch uuid not null unique,
  deployment_id uuid not null,
  owner_id uuid not null,
  session_key text not null check(session_key ~ '^[a-f0-9]{64}$'),
  mode text not null check(mode in ('run','receipt')),
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  check(valid_until > valid_from and valid_until <= valid_from + interval '24 hours')
);
create index incident_batch_grants_latest on incident_batch_control.grants
  (deployment_id,owner_id,session_key,mode,serial_id desc);
create table incident_batch_control.revocations (
  epoch uuid primary key references incident_batch_control.grants(epoch),
  revoked_at timestamptz not null default clock_timestamp()
);
revoke all on incident_batch_control.grants,incident_batch_control.revocations from public;
-- All control writers must acquire this same exclusive transaction lock
-- BEFORE insertion; runtime reader takes a shared transaction lock.
-- No UPDATE, DELETE, TRUNCATE, sequence reset or direct runtime INSERT.
create function incident_batch_control.lock_writer() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(1414679379,184);
  return new;
end;
$$;
revoke all on function incident_batch_control.lock_writer() from public;
create trigger incident_batch_grant_insert_fence before insert on incident_batch_control.grants
for each row execute function incident_batch_control.lock_writer();
create trigger incident_batch_revocation_insert_fence before insert on incident_batch_control.revocations
for each row execute function incident_batch_control.lock_writer();
create function incident_batch_control.read_authority_locked(
  p_deployment uuid,p_owner uuid,p_session text,p_mode text
) returns table(epoch text,owner_id text,deployment_id text,session_key text,mode text,active boolean)
language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
  g incident_batch_control.grants%rowtype;
  observed_at timestamptz;
begin
  if p_deployment is null or p_owner is null or p_session is null or
     p_session !~ '^[a-f0-9]{64}$' or p_mode is null or p_mode not in ('run','receipt')
     or pg_catalog.pg_is_in_recovery() then return; end if;
  if not pg_catalog.pg_try_advisory_xact_lock_shared(1414679379,184) then return; end if;
  -- READ COMMITTED is required so a statement started before revocation
  -- cannot return a superseded generation after taking the fence.
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then return; end if;
  select a.* into g from incident_batch_control.grants a
   where a.deployment_id=p_deployment and a.owner_id=p_owner
     and a.session_key=p_session and a.mode=p_mode
   order by a.serial_id desc limit 1;
  if not found then return; end if;
  observed_at:=pg_catalog.clock_timestamp();
  if observed_at<g.valid_from or observed_at>=g.valid_until or
     exists(select 1 from incident_batch_control.revocations r where r.epoch=g.epoch)
     then return; end if;
  return query select g.epoch::text,g.owner_id::text,g.deployment_id::text,g.session_key,g.mode,true;
end;
$$;
revoke all on function incident_batch_control.read_authority_locked(uuid,uuid,text,text) from public;
-- Review before enabling: restricted owner of schema/tables/functions/sequence,
-- runtime USAGE+EXECUTE only, distinct operator INSERT on grants/revocations,
-- no runtime direct table read/write or ownership or membership in owner role.
-- Operator must take exclusive lock BEFORE INSERT to serialize sequence
-- allocation; trigger is a second fence, not a substitute for that protocol.
-- No fallback to earlier grant: latest expired, future or revoked => denial.
commit;
