// Exact candidate function bodies, not generated from the live database.
// Derived from Y/Z/AB SQL at 8afdb322490cec44f65863b532d3240c444fe0a4; update only with reviewed DDL.
export const incidentBatchFunctionManifest=[
  {
    "name": "lock_writer",
    "args": "",
    "source": "\nbegin\n  perform pg_catalog.pg_advisory_xact_lock(1414679379,184);\n  return new;\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": false,
    "operator": false
  },
  {
    "name": "read_authority_locked",
    "args": "uuid, uuid, text, text",
    "source": "\ndeclare\n  g incident_batch_control.grants%rowtype;\n  observed_at timestamptz;\nbegin\n  if p_deployment is null or p_owner is null or p_session is null or\n     p_session !~ '^[a-f0-9]{64}$' or p_mode is null or p_mode not in ('run','receipt')\n     or pg_catalog.pg_is_in_recovery() then return; end if;\n  if not pg_catalog.pg_try_advisory_xact_lock_shared(1414679379,184) then return; end if;\n  -- READ COMMITTED is required so a statement started before revocation\n  -- cannot return a superseded generation after taking the fence.\n  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then return; end if;\n  select a.* into g from incident_batch_control.grants a\n   where a.deployment_id=p_deployment and a.owner_id=p_owner\n     and a.session_key=p_session and a.mode=p_mode\n   order by a.serial_id desc limit 1;\n  if not found then return; end if;\n  observed_at:=pg_catalog.clock_timestamp();\n  if observed_at<g.valid_from or observed_at>=g.valid_until or\n     exists(select 1 from incident_batch_control.revocations r where r.epoch=g.epoch)\n     then return; end if;\n  return query select g.epoch::text,g.owner_id::text,g.deployment_id::text,g.session_key,g.mode,true;\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": true,
    "operator": false
  },
  {
    "name": "operator_allowed",
    "args": "uuid, uuid, boolean",
    "source": "\n  select exists(\n    select 1 from incident_batch_control.operator_scopes s join pg_catalog.pg_roles r\n      on r.oid=s.login_oid and r.rolname=s.login_name\n    where r.rolname=session_user and r.rolcanlogin and not r.rolsuper\n      and s.deployment_id=p_deployment and s.owner_id=p_owner\n      and case when p_issue then s.can_issue else s.can_revoke end\n    for share of s\n  );\n",
    "language": "sql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": false,
    "operator": false
  },
  {
    "name": "session_scope_key",
    "args": "uuid, uuid, text",
    "source": "\n  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(\n    '[\"incident-batch-authority-scope-v1\",\"'||p_deployment::text||'\",\"'||p_owner::text||'\",\"'||p_hash||'\"]','UTF8')),'hex');\n",
    "language": "sql",
    "definer": false,
    "strict": true,
    "volatility": "i",
    "runtime": false,
    "operator": false
  },
  {
    "name": "issue_authority",
    "args": "uuid, uuid, text, text, uuid, uuid, integer",
    "source": "\ndeclare\n  k text;\n  previous uuid;\n  session_until timestamptz;\n  observed_at timestamptz;\n  deadline timestamptz;\nbegin\n  if p_deployment is null or p_owner is null or p_epoch is null or p_hash is null\n    or p_hash !~ '^[a-f0-9]{64}$' or p_mode is null or p_mode not in ('run','receipt')\n    or p_ttl is null or p_ttl not between 60 and 86400 or p_epoch=p_expected\n    or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'\n    then return; end if;\n  if not incident_batch_control.operator_allowed(p_deployment,p_owner,true) then return; end if;\n  -- Same ordering as Y: live user/session first, authority lock second.\n  select s.expires_at into session_until from public.users u join public.sessions s on s.user_id=u.id\n    where u.id=p_owner and s.token_hash=p_hash and s.expires_at>pg_catalog.clock_timestamp()\n      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null\n      and u.owner_id is null and u.roles=array['admin']::text[] and u.admin_preview_until is null\n    for share of u,s;\n  if not found then return; end if;\n  if not pg_catalog.pg_try_advisory_xact_lock(1414679379,184) then return; end if;\n  observed_at:=pg_catalog.clock_timestamp();\n  deadline:=least(session_until,observed_at+pg_catalog.make_interval(secs=>p_ttl));\n  if deadline<observed_at+interval '60 seconds' then return; end if;\n  k:=incident_batch_control.session_scope_key(p_deployment,p_owner,p_hash);\n  select g.epoch into previous from incident_batch_control.grants g\n    where g.deployment_id=p_deployment and g.owner_id=p_owner and g.session_key=k and g.mode=p_mode\n    order by g.serial_id desc limit 1;\n  if previous is distinct from p_expected then return; end if;\n  if exists(select 1 from incident_batch_control.grants g where g.epoch=p_epoch) then return; end if;\n  insert into incident_batch_control.grants(epoch,deployment_id,owner_id,session_key,mode,valid_from,valid_until)\n    values(p_epoch,p_deployment,p_owner,k,p_mode,observed_at,deadline);\n  return query select 'issued'::text,p_epoch::text;\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": false,
    "operator": true
  },
  {
    "name": "revoke_authority",
    "args": "uuid, uuid, text, text, uuid",
    "source": "\ndeclare\n  k text;\nbegin\n  if p_deployment is null or p_owner is null or p_epoch is null or p_hash is null\n    or p_hash !~ '^[a-f0-9]{64}$' or p_mode is null or p_mode not in ('run','receipt')\n    or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'\n    then return; end if;\n  if not incident_batch_control.operator_allowed(p_deployment,p_owner,false) then return; end if;\n  if not pg_catalog.pg_try_advisory_xact_lock(1414679379,184) then return; end if;\n  k:=incident_batch_control.session_scope_key(p_deployment,p_owner,p_hash);\n  -- Revocation remains possible for an expired or deleted session; exact\n  -- historical scope is mandatory and no user lock is taken after this fence.\n  if not exists(select 1 from incident_batch_control.grants g where g.epoch=p_epoch\n    and g.deployment_id=p_deployment and g.owner_id=p_owner and g.session_key=k and g.mode=p_mode)\n    then return; end if;\n  if exists(select 1 from incident_batch_control.revocations r where r.epoch=p_epoch) then\n    return query select 'already_revoked'::text,p_epoch::text; return;\n  end if;\n  insert into incident_batch_control.revocations(epoch) values(p_epoch);\n  return query select 'revoked'::text,p_epoch::text;\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": false,
    "operator": true
  },
  {
    "name": "deny_batch_event_mutation",
    "args": "",
    "source": "\nbegin\n  raise exception 'incident batch events are append only';\nend;\n",
    "language": "plpgsql",
    "definer": false,
    "strict": false,
    "volatility": "v",
    "runtime": false,
    "operator": false
  },
  {
    "name": "append_batch_event",
    "args": "uuid, text, text, jsonb, text, uuid",
    "source": "\ndeclare\n  j constant text:='owner.incident.batch_journal.v1';\n  t constant text:='owner.incident.batch_terminal.v1';\n  deployment uuid;\n  a text;\n  k text;\n  prior incident_batch_control.batch_events%rowtype;\n  lane incident_batch_control.batch_events%rowtype;\n  ev incident_batch_control.batch_events%rowtype;\n  saved incident_batch_control.batch_events%rowtype;\n  phase text;\n  digest text;\n  result_hash text;\nbegin\n  if p_owner is null or p_epoch is null or p_session_hash is null or p_session_hash !~ '^[a-f0-9]{64}$'\n    or p_action is null or p_action not in (j,t) or p_target is null\n    or p_target !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'\n    or p_data is null or jsonb_typeof(p_data)<>'object'\n    or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'\n    then return; end if;\n  select s.deployment_id into deployment from incident_batch_control.batch_writer_scope s\n    join pg_catalog.pg_roles r on r.oid=s.login_oid and r.rolname=s.login_name\n    where r.rolname=session_user and r.rolcanlogin and not r.rolsuper and s.owner_id=p_owner for share of s;\n  if not found then return; end if;\n  -- Same ordering as P/R. Existing caller already holds P lock.\n  if not pg_catalog.pg_try_advisory_xact_lock(1414679379,18) then return; end if;\n  perform 1 from public.users u join public.sessions s on s.user_id=u.id\n    where u.id=p_owner and s.token_hash=p_session_hash and s.expires_at>pg_catalog.clock_timestamp()\n      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null\n      and u.owner_id is null and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s;\n  if not found then return; end if;\n  k:=incident_batch_control.session_scope_key(deployment,p_owner,p_session_hash);\n  if not exists(select 1 from incident_batch_control.read_authority_locked(deployment,p_owner,k,'run') g\n    where g.epoch=p_epoch::text and g.active) then return; end if;\n  a:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(\n    '[\"incident-batch-authority-v1\",\"'||p_owner::text||'\",\"'||p_session_hash||'\",\"'||p_epoch::text||'\"]','UTF8')),'hex');\n  if p_data->>'authorityDigest' is distinct from a then return; end if;\n  -- Never treat an existing legacy journal as empty. No automatic import,\n  -- fallback or reset; resolve and migrate offline before enabling.\n  if exists(select 1 from public.audit_log l where l.action in (j,t)) then return; end if;\n  select b.* into prior from incident_batch_control.batch_events b\n    where b.action=j and b.target=p_target order by b.id desc limit 1;\n  select b.* into lane from incident_batch_control.batch_events b\n    where b.action=j order by b.id desc limit 1;\n  select b.* into ev from incident_batch_control.batch_events b where b.action=t and b.target=p_target;\n  if p_action=j then\n    if not (p_data ?& array['requestId','digest','authorityDigest','phase','resultDigest'])\n      or p_data-array['requestId','digest','authorityDigest','phase','resultDigest']<>'{}'::jsonb\n      or p_data->>'requestId' is distinct from p_target then return; end if;\n    phase:=p_data->>'phase';digest:=p_data->>'digest';result_hash:=p_data->>'resultDigest';\n    if phase is null or phase not in ('reserved','dispatched','not_dispatched','confirmed')\n      or digest is null or digest !~ '^[a-f0-9]{64}$'\n      or (phase='confirmed' and (result_hash is null or result_hash !~ '^[a-f0-9]{64}$'))\n      or (phase<>'confirmed' and p_data->'resultDigest' is distinct from 'null'::jsonb)\n      then return; end if;\n    if phase='reserved' then\n      if prior.id is not null or ev.id is not null\n        or (lane.id is not null and lane.data->>'phase' not in ('confirmed','not_dispatched')) then return; end if;\n    else\n      if prior.id is null or lane.id is distinct from prior.id or prior.actor_id is distinct from p_owner\n        or prior.data->>'digest' is distinct from digest or prior.data->>'authorityDigest' is distinct from a\n        then return; end if;\n      if phase in ('dispatched','not_dispatched') then\n        if prior.data->>'phase' is distinct from 'reserved' or ev.id is not null then return; end if;\n      else\n        if prior.data->>'phase' is distinct from 'dispatched' or ev.id is null\n          or ev.actor_id is distinct from p_owner or ev.data->>'authorityDigest' is distinct from a\n          or ev.data->>'requestDigest' is distinct from digest or ev.data->>'resultDigest' is distinct from result_hash\n          then return; end if;\n      end if;\n    end if;\n  else\n    if not (p_data ?& array['input','authorityDigest','requestDigest','resultDigest','page'])\n      or p_data-array['input','authorityDigest','requestDigest','resultDigest','page']<>'{}'::jsonb\n      or jsonb_typeof(p_data->'input') is distinct from 'object' or jsonb_typeof(p_data->'page') is distinct from 'object'\n      or p_data->'input'->>'requestId' is distinct from p_target\n      or p_data->>'resultDigest' is null or p_data->>'resultDigest' !~ '^[a-f0-9]{64}$'\n      or prior.id is null or lane.id is distinct from prior.id or prior.actor_id is distinct from p_owner\n      or prior.data->>'phase' is distinct from 'dispatched'\n      or prior.data->>'authorityDigest' is distinct from a\n      or prior.data->>'digest' is distinct from p_data->>'requestDigest' or ev.id is not null\n      then return; end if;\n  end if;\n  insert into incident_batch_control.batch_events(actor_id,action,target,data)\n    values(p_owner,p_action,p_target,p_data) returning * into saved;\n  return query select saved.id::text,saved.actor_id::text,saved.target,saved.data;\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": true,
    "operator": false
  },
  {
    "name": "write_batch_notice",
    "args": "uuid, text, uuid, uuid, uuid, uuid, bigint, text, bigint, bigint, bigint",
    "source": "\ndeclare\n deployment uuid;\n k text;\n a text;\n lane incident_batch_control.batch_events%rowtype;\n assignment jsonb;\n due_ms bigint;\n now_ms bigint;\n n bigint;\nbegin\n if p_owner is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_epoch is null\n   or p_request is null or p_correlation is null or p_attempt is null or p_correlation=p_attempt\n   or p_consumed is null or p_consumed not between 0 and 253402300799999\n   or p_due is null or p_due<=p_consumed or p_due>253402300799999\n   or p_level is null or p_level not in ('overdue','critical')\n   or p_review is null or p_review not between 60000 and 604800000\n   or p_critical is null or p_critical not between 60000 and 604800000\n   or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'\n   then return; end if;\n select s.deployment_id into deployment from incident_batch_control.batch_writer_scope s\n   join pg_catalog.pg_roles r on r.oid=s.login_oid and r.rolname=s.login_name\n   where r.rolname=session_user and r.rolcanlogin and not r.rolsuper and s.owner_id=p_owner for share of s;\n if not found then return; end if;\n -- Called under triage lock and incident row lock. Try-only P lock avoids\n -- waiting against a concurrent journal transaction holding authority.\n if not pg_catalog.pg_try_advisory_xact_lock(1414679379,13) then return; end if;\n if not pg_catalog.pg_try_advisory_xact_lock(1414679379,18) then return; end if;\n perform 1 from public.incident_operations o where o.correlation_id=p_correlation\n   and o.component='worker' and o.operation_kind='other' and o.source_key='diagnostics_cleanup'\n   and o.outcome='failed' and o.disposition='schedule_retry' and o.retries_completed=0\n   and o.retry_ref_attempt_id=p_attempt and o.retry_ref_reserved_at is not null\n   and o.retry_ref_reserved_at<=o.retry_ref_consumed_at\n   and floor(extract(epoch from o.retry_ref_consumed_at)*1000)::bigint=p_consumed for update;\n if not found then return; end if;\n perform 1 from public.users u join public.sessions s on s.user_id=u.id\n   where u.id=p_owner and s.token_hash=p_hash and s.expires_at>pg_catalog.clock_timestamp()\n     and u.status='active' and u.deleted_at is null and u.delete_requested_at is null\n     and u.owner_id is null and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s;\n if not found then return; end if;\n k:=incident_batch_control.session_scope_key(deployment,p_owner,p_hash);\n if not exists(select 1 from incident_batch_control.read_authority_locked(deployment,p_owner,k,'run') g\n   where g.epoch=p_epoch::text and g.active) then return; end if;\n a:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(\n   '[\"incident-batch-authority-v1\",\"'||p_owner::text||'\",\"'||p_hash||'\",\"'||p_epoch::text||'\"]','UTF8')),'hex');\n select b.* into lane from incident_batch_control.batch_events b\n   where b.action='owner.incident.batch_journal.v1' order by b.id desc limit 1;\n if lane.id is null or lane.actor_id is distinct from p_owner or lane.target is distinct from p_request::text\n   or lane.data->>'phase' is distinct from 'dispatched' or lane.data->>'authorityDigest' is distinct from a\n   or exists(select 1 from incident_batch_control.batch_events b\n      where b.action='owner.incident.batch_terminal.v1' and b.target=p_request::text)\n   then return; end if;\n select l.data into assignment from public.audit_log l where l.action='owner.incident.recovery_assignment.v1'\n   and l.target=p_correlation::text order by l.id desc limit 1;\n if found then\n   if assignment->>'attemptEventId' is distinct from p_attempt::text\n     or assignment->>'consumedAtMs' is distinct from p_consumed::text\n     or assignment->>'dueAtMs' is null or assignment->>'dueAtMs' !~ '^[0-9]{1,15}$'\n     then return; end if;\n   due_ms:=(assignment->>'dueAtMs')::bigint;\n else due_ms:=p_consumed+p_review; end if;\n now_ms:=floor(extract(epoch from pg_catalog.clock_timestamp())*1000)::bigint;\n if due_ms<>p_due or now_ms<=due_ms or\n   (case when now_ms-due_ms>=p_critical then 'critical' else 'overdue' end)<>p_level then return; end if;\n if exists(select 1 from incident_batch_control.batch_notices b where b.correlation_id=p_correlation\n   and b.attempt_id=p_attempt and b.level=p_level and b.recipient_id=p_owner)\n   or exists(select 1 from public.audit_log l where l.action='owner.incident.recovery_escalation.v1'\n   and l.target=p_correlation::text and l.data->>'attemptEventId'=p_attempt::text\n   and l.data->>'level'=p_level and l.data->>'recipientId'=p_owner::text)\n   then return query select 'already_notified'::text; return; end if;\n insert into public.notifications(user_id,kind,title,body,data)\n values(p_owner,'incident_admin',case when p_level='critical' then 'Требуется срочная сверка' else 'Просрочена проверка операции' end,\n   'Откройте очередь «Требуется вмешательство». Повторный запуск запрещён.',\n   jsonb_build_object('kind','incident_admin','level',p_level)) returning id into n;\n insert into incident_batch_control.batch_notices(correlation_id,attempt_id,level,recipient_id,consumed_ms,request_id,notification_id)\n values(p_correlation,p_attempt,p_level,p_owner,p_consumed,p_request,n);\n return query select 'notified'::text;\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": true,
    "operator": false
  },
  {
    "name": "inspect_batch_lane",
    "args": "uuid, uuid",
    "source": "\ndeclare\n lane incident_batch_control.batch_events%rowtype;\nbegin\n if p_deployment is null or p_owner is null or pg_catalog.pg_is_in_recovery()\n   or pg_catalog.current_setting('transaction_isolation')<>'read committed' then return; end if;\n if not incident_batch_control.operator_allowed(p_deployment,p_owner,false) then return; end if;\n if not exists(select 1 from incident_batch_control.batch_writer_scope s where s.deployment_id=p_deployment and s.owner_id=p_owner) then return; end if;\n if not pg_catalog.pg_try_advisory_xact_lock(1414679379,18) then return; end if;\n if exists(select 1 from public.audit_log l where l.action in ('owner.incident.batch_journal.v1','owner.incident.batch_terminal.v1')) then return; end if;\n select b.* into lane from incident_batch_control.batch_events b\n   where b.action='owner.incident.batch_journal.v1' order by b.id desc limit 1;\n if lane.id is null then return query select null::text,'empty'::text,false,0; return; end if;\n if lane.actor_id is distinct from p_owner then return; end if;\n return query select lane.target,lane.data->>'phase',\n   exists(select 1 from incident_batch_control.batch_events b where b.target=lane.target and b.action='owner.incident.batch_terminal.v1'),\n   (select count(*)::integer from incident_batch_control.batch_notices b where b.request_id=lane.target::uuid and b.recipient_id=p_owner);\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": false,
    "operator": true
  },
  {
    "name": "inspect_batch_request",
    "args": "uuid, uuid, uuid",
    "source": "\nbegin\n if p_deployment is null or p_owner is null or p_request is null or pg_catalog.pg_is_in_recovery()\n   or pg_catalog.current_setting('transaction_isolation')<>'read committed' then return; end if;\n if not incident_batch_control.operator_allowed(p_deployment,p_owner,false) then return; end if;\n if not exists(select 1 from incident_batch_control.batch_writer_scope s\n   where s.deployment_id=p_deployment and s.owner_id=p_owner) then return; end if;\n if not pg_catalog.pg_try_advisory_xact_lock(1414679379,18) then return; end if;\n if exists(select 1 from public.audit_log l where l.action in ('owner.incident.batch_journal.v1','owner.incident.batch_terminal.v1')) then return; end if;\n if exists(select 1 from incident_batch_control.batch_events b where b.target=p_request::text and b.actor_id<>p_owner)\n   or exists(select 1 from incident_batch_control.batch_notices n where n.request_id=p_request and n.recipient_id<>p_owner)\n   then return; end if;\n return query select\n   (select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'action',e.action,'data',e.data) order by e.id),'[]'::jsonb)\n     from (select b.id,b.action,b.data from incident_batch_control.batch_events b\n       where b.target=p_request::text and b.actor_id=p_owner order by b.id limit 5) e),\n   (select count(*)::integer from (select 1 from incident_batch_control.batch_notices n\n     where n.request_id=p_request and n.recipient_id=p_owner limit 26) x);\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": false,
    "operator": true
  },
  {
    "name": "inspect_authority_epoch",
    "args": "uuid, uuid, text, text, uuid",
    "source": "\ndeclare\n k text;\n g incident_batch_control.grants%rowtype;\n newest uuid;\nbegin\n if p_deployment is null or p_owner is null or p_epoch is null or p_hash is null\n   or p_hash !~ '^[a-f0-9]{64}$' or p_mode is null or p_mode not in ('run','receipt')\n   or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'\n   then return; end if;\n if not incident_batch_control.operator_allowed(p_deployment,p_owner,false) then return; end if;\n if not pg_catalog.pg_try_advisory_xact_lock_shared(1414679379,184) then return; end if;\n k:=incident_batch_control.session_scope_key(p_deployment,p_owner,p_hash);\n select a.* into g from incident_batch_control.grants a where a.epoch=p_epoch;\n if not found then return query select p_epoch::text,false,false,false; return; end if;\n if g.deployment_id<>p_deployment or g.owner_id<>p_owner or g.session_key<>k or g.mode<>p_mode then return; end if;\n select a.epoch into newest from incident_batch_control.grants a where a.deployment_id=p_deployment\n   and a.owner_id=p_owner and a.session_key=k and a.mode=p_mode order by a.serial_id desc limit 1;\n return query select p_epoch::text,true,newest=p_epoch,\n   exists(select 1 from incident_batch_control.revocations r where r.epoch=p_epoch);\nend;\n",
    "language": "plpgsql",
    "definer": true,
    "strict": false,
    "volatility": "v",
    "runtime": false,
    "operator": true
  }
] as const;
export const incidentBatchTableManifest=[
  {
    "schema": "incident_batch_control",
    "name": "grants",
    "columns": [
      "serial_id:bigint:a",
      "epoch:uuid:",
      "deployment_id:uuid:",
      "owner_id:uuid:",
      "session_key:text:",
      "mode:text:",
      "valid_from:timestamp with time zone:",
      "valid_until:timestamp with time zone:"
    ],
    "constraints": {
      "p": 1,
      "u": 1,
      "c": 3,
      "f": 0
    },
    "runtime": [],
    "indexes": [
      "grants_pkey",
      "grants_epoch_key",
      "incident_batch_grants_latest"
    ]
  },
  {
    "schema": "incident_batch_control",
    "name": "revocations",
    "columns": [
      "epoch:uuid:",
      "revoked_at:timestamp with time zone:"
    ],
    "constraints": {
      "p": 1,
      "u": 0,
      "c": 0,
      "f": 1
    },
    "runtime": [],
    "indexes": [
      "revocations_pkey"
    ]
  },
  {
    "schema": "incident_batch_control",
    "name": "operator_scopes",
    "columns": [
      "login_name:name:",
      "login_oid:oid:",
      "deployment_id:uuid:",
      "owner_id:uuid:",
      "can_issue:boolean:",
      "can_revoke:boolean:"
    ],
    "constraints": {
      "p": 1,
      "u": 0,
      "c": 0,
      "f": 0
    },
    "runtime": [],
    "indexes": [
      "operator_scopes_pkey"
    ]
  },
  {
    "schema": "incident_batch_control",
    "name": "batch_events",
    "columns": [
      "id:bigint:a",
      "actor_id:uuid:",
      "action:text:",
      "target:text:",
      "data:jsonb:",
      "created_at:timestamp with time zone:"
    ],
    "constraints": {
      "p": 1,
      "u": 0,
      "c": 3,
      "f": 0
    },
    "runtime": [
      "SELECT"
    ],
    "indexes": [
      "batch_events_pkey",
      "incident_batch_events_history",
      "incident_batch_events_latest",
      "incident_batch_events_terminal_once",
      "incident_batch_events_phase_once"
    ]
  },
  {
    "schema": "incident_batch_control",
    "name": "batch_writer_scope",
    "columns": [
      "login_name:name:",
      "login_oid:oid:",
      "deployment_id:uuid:",
      "owner_id:uuid:"
    ],
    "constraints": {
      "p": 1,
      "u": 1,
      "c": 0,
      "f": 0
    },
    "runtime": [],
    "indexes": [
      "batch_writer_scope_pkey",
      "batch_writer_scope_login_oid_key"
    ]
  },
  {
    "schema": "public",
    "name": "incident_batch_admission",
    "columns": [
      "mode:text:",
      "scope:text:",
      "scope_key:text:",
      "used:integer:",
      "window_seconds:integer:",
      "window_start:bigint:"
    ],
    "constraints": {
      "p": 1,
      "u": 0,
      "c": 7,
      "f": 0
    },
    "runtime": [
      "SELECT",
      "INSERT",
      "UPDATE"
    ],
    "indexes": [
      "incident_batch_admission_pkey"
    ]
  },
  {
    "schema": "incident_batch_control",
    "name": "batch_notices",
    "columns": [
      "correlation_id:uuid:",
      "attempt_id:uuid:",
      "level:text:",
      "recipient_id:uuid:",
      "consumed_ms:bigint:",
      "request_id:uuid:",
      "notification_id:bigint:",
      "created_at:timestamp with time zone:"
    ],
    "constraints": {
      "p": 1,
      "u": 1,
      "c": 2,
      "f": 0
    },
    "runtime": [],
    "indexes": [
      "batch_notices_pkey",
      "batch_notices_notification_id_key"
    ]
  }
] as const;
export const incidentBatchTriggerManifest=[
  {
    "table": "grants",
    "name": "incident_batch_grant_insert_fence",
    "fn": "lock_writer",
    "type": 7
  },
  {
    "table": "revocations",
    "name": "incident_batch_revocation_insert_fence",
    "fn": "lock_writer",
    "type": 7
  },
  {
    "table": "batch_events",
    "name": "incident_batch_events_immutable",
    "fn": "deny_batch_event_mutation",
    "type": 58
  },
  {
    "table": "batch_notices",
    "name": "incident_batch_notices_immutable",
    "fn": "deny_batch_event_mutation",
    "type": 58
  }
] as const;
