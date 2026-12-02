-- P12-18 AD/AE candidate, after Y/Z/AB. No automatic activation.
begin;
create table incident_batch_control.batch_notices (
  correlation_id uuid not null,
  attempt_id uuid not null,
  level text not null check(level in ('overdue','critical')),
  recipient_id uuid not null,
  consumed_ms bigint not null check(consumed_ms>=0),
  request_id uuid not null,
  notification_id bigint not null unique,
  created_at timestamptz not null default clock_timestamp(),
  primary key(correlation_id,attempt_id,level,recipient_id)
);
revoke all on incident_batch_control.batch_notices from public;
create trigger incident_batch_notices_immutable before update or delete or truncate
on incident_batch_control.batch_notices for each statement execute function incident_batch_control.deny_batch_event_mutation();
create function incident_batch_control.write_batch_notice(
 p_owner uuid,p_hash text,p_epoch uuid,p_request uuid,p_correlation uuid,p_attempt uuid,
 p_consumed bigint,p_level text,p_due bigint,p_review bigint,p_critical bigint
) returns table(status text)
language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
 deployment uuid;
 k text;
 a text;
 lane incident_batch_control.batch_events%rowtype;
 assignment jsonb;
 due_ms bigint;
 now_ms bigint;
 n bigint;
begin
 if p_owner is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_epoch is null
   or p_request is null or p_correlation is null or p_attempt is null or p_correlation=p_attempt
   or p_consumed is null or p_consumed not between 0 and 253402300799999
   or p_due is null or p_due<=p_consumed or p_due>253402300799999
   or p_level is null or p_level not in ('overdue','critical')
   or p_review is null or p_review not between 60000 and 604800000
   or p_critical is null or p_critical not between 60000 and 604800000
   or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'
   then return; end if;
 select s.deployment_id into deployment from incident_batch_control.batch_writer_scope s
   join pg_catalog.pg_roles r on r.oid=s.login_oid and r.rolname=s.login_name
   where r.rolname=session_user and r.rolcanlogin and not r.rolsuper and s.owner_id=p_owner for share of s;
 if not found then return; end if;
 -- Called under triage lock and incident row lock. Try-only P lock avoids
 -- waiting against a concurrent journal transaction holding authority.
 if not pg_catalog.pg_try_advisory_xact_lock(1414679379,13) then return; end if;
 if not pg_catalog.pg_try_advisory_xact_lock(1414679379,18) then return; end if;
 perform 1 from public.incident_operations o where o.correlation_id=p_correlation
   and o.component='worker' and o.operation_kind='other' and o.source_key='diagnostics_cleanup'
   and o.outcome='failed' and o.disposition='schedule_retry' and o.retries_completed=0
   and o.retry_ref_attempt_id=p_attempt and o.retry_ref_reserved_at is not null
   and o.retry_ref_reserved_at<=o.retry_ref_consumed_at
   and floor(extract(epoch from o.retry_ref_consumed_at)*1000)::bigint=p_consumed for update;
 if not found then return; end if;
 perform 1 from public.users u join public.sessions s on s.user_id=u.id
   where u.id=p_owner and s.token_hash=p_hash and s.expires_at>pg_catalog.clock_timestamp()
     and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
     and u.owner_id is null and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s;
 if not found then return; end if;
 k:=incident_batch_control.session_scope_key(deployment,p_owner,p_hash);
 if not exists(select 1 from incident_batch_control.read_authority_locked(deployment,p_owner,k,'run') g
   where g.epoch=p_epoch::text and g.active) then return; end if;
 a:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
   '["incident-batch-authority-v1","'||p_owner::text||'","'||p_hash||'","'||p_epoch::text||'"]','UTF8')),'hex');
 select b.* into lane from incident_batch_control.batch_events b
   where b.action='owner.incident.batch_journal.v1' order by b.id desc limit 1;
 if lane.id is null or lane.actor_id is distinct from p_owner or lane.target is distinct from p_request::text
   or lane.data->>'phase' is distinct from 'dispatched' or lane.data->>'authorityDigest' is distinct from a
   or exists(select 1 from incident_batch_control.batch_events b
      where b.action='owner.incident.batch_terminal.v1' and b.target=p_request::text)
   then return; end if;
 select l.data into assignment from public.audit_log l where l.action='owner.incident.recovery_assignment.v1'
   and l.target=p_correlation::text order by l.id desc limit 1;
 if found then
   if assignment->>'attemptEventId' is distinct from p_attempt::text
     or assignment->>'consumedAtMs' is distinct from p_consumed::text
     or assignment->>'dueAtMs' is null or assignment->>'dueAtMs' !~ '^[0-9]{1,15}$'
     then return; end if;
   due_ms:=(assignment->>'dueAtMs')::bigint;
 else due_ms:=p_consumed+p_review; end if;
 now_ms:=floor(extract(epoch from pg_catalog.clock_timestamp())*1000)::bigint;
 if due_ms<>p_due or now_ms<=due_ms or
   (case when now_ms-due_ms>=p_critical then 'critical' else 'overdue' end)<>p_level then return; end if;
 if exists(select 1 from incident_batch_control.batch_notices b where b.correlation_id=p_correlation
   and b.attempt_id=p_attempt and b.level=p_level and b.recipient_id=p_owner)
   or exists(select 1 from public.audit_log l where l.action='owner.incident.recovery_escalation.v1'
   and l.target=p_correlation::text and l.data->>'attemptEventId'=p_attempt::text
   and l.data->>'level'=p_level and l.data->>'recipientId'=p_owner::text)
   then return query select 'already_notified'::text; return; end if;
 insert into public.notifications(user_id,kind,title,body,data)
 values(p_owner,'incident_admin',case when p_level='critical' then 'Требуется срочная сверка' else 'Просрочена проверка операции' end,
   'Откройте очередь «Требуется вмешательство». Повторный запуск запрещён.',
   jsonb_build_object('kind','incident_admin','level',p_level)) returning id into n;
 insert into incident_batch_control.batch_notices(correlation_id,attempt_id,level,recipient_id,consumed_ms,request_id,notification_id)
 values(p_correlation,p_attempt,p_level,p_owner,p_consumed,p_request,n);
 return query select 'notified'::text;
end;
$$;
revoke all on function incident_batch_control.write_batch_notice(uuid,text,uuid,uuid,uuid,uuid,bigint,text,bigint,bigint,bigint) from public;

create function incident_batch_control.inspect_batch_lane(p_deployment uuid,p_owner uuid)
returns table(request_id text,phase text,evidence_present boolean,notice_count integer)
language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
 lane incident_batch_control.batch_events%rowtype;
begin
 if p_deployment is null or p_owner is null or pg_catalog.pg_is_in_recovery()
   or pg_catalog.current_setting('transaction_isolation')<>'read committed' then return; end if;
 if not incident_batch_control.operator_allowed(p_deployment,p_owner,false) then return; end if;
 if not exists(select 1 from incident_batch_control.batch_writer_scope s where s.deployment_id=p_deployment and s.owner_id=p_owner) then return; end if;
 if not pg_catalog.pg_try_advisory_xact_lock(1414679379,18) then return; end if;
 if exists(select 1 from public.audit_log l where l.action in ('owner.incident.batch_journal.v1','owner.incident.batch_terminal.v1')) then return; end if;
 select b.* into lane from incident_batch_control.batch_events b
   where b.action='owner.incident.batch_journal.v1' order by b.id desc limit 1;
 if lane.id is null then return query select null::text,'empty'::text,false,0; return; end if;
 if lane.actor_id is distinct from p_owner then return; end if;
 return query select lane.target,lane.data->>'phase',
   exists(select 1 from incident_batch_control.batch_events b where b.target=lane.target and b.action='owner.incident.batch_terminal.v1'),
   (select count(*)::integer from incident_batch_control.batch_notices b where b.request_id=lane.target::uuid and b.recipient_id=p_owner);
end;
$$;
revoke all on function incident_batch_control.inspect_batch_lane(uuid,uuid) from public;
-- Runtime EXECUTE write_batch_notice only; operator EXECUTE inspect_batch_lane
-- only in addition to Z as applicable. No direct access to batch_notices.
-- Control owner needs minimal public.notifications insert/sequence and
-- source row-lock access. Disable all other escalation writers for the same
-- lane before activation: legacy read compatibility alone is not protection.
commit;
