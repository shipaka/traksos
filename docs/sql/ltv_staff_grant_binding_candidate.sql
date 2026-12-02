-- CANDIDATE ONLY. Requires canonical #444 assignment schema and financial grant stream.
-- A binding is not a second employee registry or a second grant stream.
create table ltv_security.financial_staff_grant_bindings (
 actor_id uuid not null,
 revision bigint not null,
 assignment_id uuid not null references public.platform_staff_cabinet_assignments(id),
 primary key(actor_id,revision),
 foreign key(actor_id,revision) references ltv_security.financial_grant_events(actor_id,revision)
);
create trigger financial_staff_grant_binding_immutable before update or delete or truncate
 on ltv_security.financial_staff_grant_bindings for each statement
 execute function ltv_security.reject_financial_grant_rewrite();
revoke all on ltv_security.financial_staff_grant_bindings from public;

-- Independent operator only. Existing grant writer provides actor CAS and
-- one stream across admin and staff grants. Never give either writer to app.
create function ltv_security.append_staff_financial_grant(
 p_actor uuid,p_expected bigint,p_assignment uuid,p_session text,p_scope text,
 p_until timestamptz,p_review text)
returns bigint language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare next_revision bigint;
begin
 if pg_is_in_recovery() or current_setting('transaction_isolation')<>'read committed' then
   raise exception 'invalid staff grant transaction';
 end if;
 if not exists(select 1 from public.platform_staff_cabinet_assignments a
   where a.id=p_assignment and a.subject_id=p_actor and a.staff_role='analyst'
     and a.accepted_at is not null and a.accepted_at<=clock_timestamp()
     and a.ended_at is null)
 then raise exception 'staff assignment unavailable'; end if;
 next_revision:=ltv_security.append_financial_grant_event(
   p_actor,p_expected,'grant',p_session,p_scope,p_until,p_review);
 insert into ltv_security.financial_staff_grant_bindings(actor_id,revision,assignment_id)
 values(p_actor,next_revision,p_assignment);
 return next_revision;
end;
$$;
revoke all on function ltv_security.append_staff_financial_grant(uuid,bigint,uuid,text,text,timestamptz,text) from public;
-- No actual grants. Owner/operator must independently verify legal disclosure,
-- canonical session, active employee and issuer and precise assignment.
-- App only reads exact latest actor revision and binding, never direct DML.
-- Revocation uses existing append_financial_grant_event('revoke',...).
-- Installing this table is required even for the updated admin reader.
