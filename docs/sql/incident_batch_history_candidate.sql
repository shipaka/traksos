-- P12-18 AG-AI candidate, after AD-AF; no active migration.
begin;
create function incident_batch_control.inspect_batch_request(p_deployment uuid,p_owner uuid,p_request uuid)
returns table(events jsonb,notice_count integer)
language plpgsql volatile security definer set search_path=pg_catalog as $$
begin
 if p_deployment is null or p_owner is null or p_request is null or pg_catalog.pg_is_in_recovery()
   or pg_catalog.current_setting('transaction_isolation')<>'read committed' then return; end if;
 if not incident_batch_control.operator_allowed(p_deployment,p_owner,false) then return; end if;
 if not exists(select 1 from incident_batch_control.batch_writer_scope s
   where s.deployment_id=p_deployment and s.owner_id=p_owner) then return; end if;
 if not pg_catalog.pg_try_advisory_xact_lock(1414679379,18) then return; end if;
 if exists(select 1 from public.audit_log l where l.action in ('owner.incident.batch_journal.v1','owner.incident.batch_terminal.v1')) then return; end if;
 if exists(select 1 from incident_batch_control.batch_events b where b.target=p_request::text and b.actor_id<>p_owner)
   or exists(select 1 from incident_batch_control.batch_notices n where n.request_id=p_request and n.recipient_id<>p_owner)
   then return; end if;
 return query select
   (select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'action',e.action,'data',e.data) order by e.id),'[]'::jsonb)
     from (select b.id,b.action,b.data from incident_batch_control.batch_events b
       where b.target=p_request::text and b.actor_id=p_owner order by b.id limit 5) e),
   (select count(*)::integer from (select 1 from incident_batch_control.batch_notices n
     where n.request_id=p_request and n.recipient_id=p_owner limit 26) x);
end;
$$;
revoke all on function incident_batch_control.inspect_batch_request(uuid,uuid,uuid) from public;

create function incident_batch_control.inspect_authority_epoch(p_deployment uuid,p_owner uuid,p_hash text,p_mode text,p_epoch uuid)
returns table(epoch text,recorded boolean,latest boolean,revoked boolean)
language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
 k text;
 g incident_batch_control.grants%rowtype;
 newest uuid;
begin
 if p_deployment is null or p_owner is null or p_epoch is null or p_hash is null
   or p_hash !~ '^[a-f0-9]{64}$' or p_mode is null or p_mode not in ('run','receipt')
   or pg_catalog.pg_is_in_recovery() or pg_catalog.current_setting('transaction_isolation')<>'read committed'
   then return; end if;
 if not incident_batch_control.operator_allowed(p_deployment,p_owner,false) then return; end if;
 if not pg_catalog.pg_try_advisory_xact_lock_shared(1414679379,184) then return; end if;
 k:=incident_batch_control.session_scope_key(p_deployment,p_owner,p_hash);
 select a.* into g from incident_batch_control.grants a where a.epoch=p_epoch;
 if not found then return query select p_epoch::text,false,false,false; return; end if;
 if g.deployment_id<>p_deployment or g.owner_id<>p_owner or g.session_key<>k or g.mode<>p_mode then return; end if;
 select a.epoch into newest from incident_batch_control.grants a where a.deployment_id=p_deployment
   and a.owner_id=p_owner and a.session_key=k and a.mode=p_mode order by a.serial_id desc limit 1;
 return query select p_epoch::text,true,newest=p_epoch,
   exists(select 1 from incident_batch_control.revocations r where r.epoch=p_epoch);
end;
$$;
revoke all on function incident_batch_control.inspect_authority_epoch(uuid,uuid,text,text,uuid) from public;
-- Only scoped operator EXECUTE; no new runtime rights and no direct table grants.
-- A missing record is an observation, never permission to replay.
commit;
