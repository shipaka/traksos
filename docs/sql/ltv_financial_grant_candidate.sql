-- CANDIDATE ONLY: not in the application migration directory.
-- Review database roles, ownership, retention and recovery before installation.
-- The runtime role must never own this schema or execute the append function.
create schema ltv_security;
revoke all on schema ltv_security from public;

create table ltv_security.financial_grant_events (
  actor_id uuid not null,
  revision bigint not null check (revision > 0),
  action text not null check (action in ('grant','revoke')),
  session_id text,
  scope_id text,
  valid_until timestamptz,
  recorded_at timestamptz not null,
  review_ref text not null unique check (review_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  primary key (actor_id, revision),
  check (
    (action = 'grant' and session_id is not null and session_id ~ '^[0-9a-f]{64}$'
      and scope_id is not null and scope_id ~ '^[A-Za-z0-9_.:-]{1,128}$'
      and valid_until is not null and valid_until > recorded_at
      and valid_until <= recorded_at + interval '24 hours')
    or
    (action = 'revoke' and session_id is null and scope_id is null and valid_until is null)
  )
);
revoke all on ltv_security.financial_grant_events from public;

create function ltv_security.reject_financial_grant_rewrite() returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  raise exception 'financial grant history is append-only';
end;
$$;
create trigger financial_grant_history_immutable
before update or delete or truncate on ltv_security.financial_grant_events
for each statement execute function ltv_security.reject_financial_grant_rewrite();

-- An offline, independently authorized writer calls this in a dedicated
-- transaction. expected_revision=0 only for an actor without history.
-- One stream per actor: issuing a new session or scope supersedes ALL prior
-- grants. Revocation is permanent for the old revision. Regrant is a new revision.
create function ltv_security.append_financial_grant_event(
  p_actor_id uuid,
  p_expected_revision bigint,
  p_action text,
  p_session_id text,
  p_scope_id text,
  p_valid_until timestamptz,
  p_review_ref text
) returns bigint
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  previous_revision bigint;
  next_revision bigint;
  event_time timestamptz;
begin
  if p_actor_id is null or p_expected_revision is null or p_expected_revision < 0 then
    raise exception 'invalid grant stream identity';
  end if;
  -- Namespace-specific transaction lock serializes changes for the actor.
  -- Primary key also rejects stale concurrent appends in older snapshots.
  perform pg_advisory_xact_lock(hashtextextended('ltv-grant-v1:' || p_actor_id::text, 0));
  select coalesce(max(revision),0) into previous_revision
    from ltv_security.financial_grant_events where actor_id=p_actor_id;
  if previous_revision <> p_expected_revision then
    raise exception 'stale grant revision' using errcode='40001';
  end if;
  if previous_revision >= 9223372036854775807 then
    raise exception 'grant revision exhausted';
  end if;
  next_revision := previous_revision + 1;
  event_time := clock_timestamp();
  insert into ltv_security.financial_grant_events(
    actor_id,revision,action,session_id,scope_id,valid_until,recorded_at,review_ref)
  values(p_actor_id,next_revision,p_action,p_session_id,p_scope_id,p_valid_until,event_time,p_review_ref);
  return next_revision;
end;
$$;
revoke all on function ltv_security.append_financial_grant_event(uuid,bigint,text,text,text,timestamptz,text) from public;
revoke all on function ltv_security.reject_financial_grant_rewrite() from public;

-- Installation procedure must explicitly grant USAGE + SELECT to runtime,
-- USAGE + EXECUTE (append only) to a separate independently approved operator,
-- and no INSERT/UPDATE/DELETE/TRUNCATE/DDL rights to either.
-- Do not create a default grant, use a cached admin role, or replay review_ref.
-- Schema owner and backup/restore remain privileged operational boundaries.
