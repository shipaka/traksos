-- T29–T31 candidate only. Do not apply before privilege and integration review.
-- Requires T15/T16/T18; existing control generation guard remains in force.
-- Separate publisher binding (not a revoker grant). No application-role grants.
begin;
create table public.admin_audit_publisher_binding (
  login_name name primary key,
  login_oid oid not null unique,
  deployment text not null references public.admin_audit_control(deployment),
  owner_id uuid not null,
  enabled boolean not null default false
);
revoke all on public.admin_audit_publisher_binding from public;

-- Separate authenticated approver; no membership or credential sharing with publisher.
create table public.admin_audit_publication_approver_binding (
  login_name name primary key,
  login_oid oid not null unique,
  deployment text not null references public.admin_audit_control(deployment),
  owner_id uuid not null,
  enabled boolean not null default false
);
create table public.admin_audit_publication_approval (
  deployment text not null references public.admin_audit_control(deployment),
  expected_generation bigint not null check (expected_generation>0 and expected_generation<9223372036854775807),
  owner_id uuid not null,
  key_id text not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}
  p_deployment text,p_owner uuid,p_expected bigint,p_key text,p_fingerprint text,
  p_window jsonb,p_attestation jsonb,p_expires bigint
) returns table(generation text)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  v_generation bigint;
  v_enabled boolean;
  v_key text;
  v_now bigint;
begin
  if pg_is_in_recovery() or p_deployment is null or p_owner is null
     or p_expected is null or p_expected<=0 or p_expected>=9223372036854775807
     or p_key is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_window is null or jsonb_typeof(p_window)<>'object' or octet_length(p_window::text)>4096
     or p_attestation is null or jsonb_typeof(p_attestation)<>'object' or octet_length(p_attestation::text)>4096
     or p_expires is null or p_expires<=0 then
    raise exception 'audit publication rejected' using errcode='22023';
  end if;
  -- Separate trusted administrator provisions this exact login name and OID.
  perform 1 from public.admin_audit_publisher_binding b
    where b.login_name=session_user and b.login_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled
    for share of b;
  if not found then
    raise exception 'audit publication rejected' using errcode='42501';
  end if;
  select c.generation,c.enabled,c.key_id into v_generation,v_enabled,v_key
    from public.admin_audit_control c where c.deployment=p_deployment and c.owner_id=p_owner for update;
  if not found or v_generation<>p_expected or v_enabled or v_key<>p_key then return; end if;
  perform 1 from public.admin_audit_trusted_key k
    where k.deployment=p_deployment and k.key_id=p_key and k.enabled and k.fingerprint=p_fingerprint
    for share of k;
  if not found then return; end if;
  -- T32: exact independent approval row and current approver binding.
  -- Row locks serialize one-way revocation with publication. In repeatable
  -- read a concurrent update can abort, never silently reuse revoked state.
  perform 1 from public.admin_audit_publication_approval a
    join public.admin_audit_publication_approver_binding ab
      on ab.login_name=a.approver_name and ab.login_oid=a.approver_oid
      and ab.deployment=a.deployment and ab.owner_id=a.owner_id
    join pg_catalog.pg_roles ar on ar.oid=ab.login_oid and ar.rolname=ab.login_name
    where a.deployment=p_deployment and a.owner_id=p_owner and a.expected_generation=p_expected
      and a.publisher_name=session_user and a.publisher_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and a.approver_name<>session_user and a.approver_oid<>a.publisher_oid
      and ab.enabled and not a.revoked and a.key_id=p_key and a.fingerprint=p_fingerprint
      and a.window=p_window and a.attestation=p_attestation and a.expires_ms=p_expires
      and not exists(select 1 from public.admin_audit_publisher_binding pb
        where pb.login_name=a.approver_name or pb.login_oid=a.approver_oid)
      and not exists(select 1 from public.admin_audit_publication_approver_binding other
        where other.login_name=session_user or other.login_oid=a.publisher_oid)
    for share of a,ab;
  if not found then return; end if;
  -- Signatures checked independently before registration; DB clock after locks.
  v_now:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
  if p_expires<=v_now
     or p_attestation->>'schema' is distinct from 'admin-audit-evidence-v1'
     or p_attestation->>'deployment' is distinct from p_deployment
     or p_attestation->>'keyId' is distinct from p_key
     or p_attestation->>'coverage' is distinct from 'complete'
     or p_attestation->'writerProvenance' is distinct from 'true'::jsonb
     or p_attestation->'historicalAttribution' is distinct from 'true'::jsonb
     or p_attestation->'retentionVerified' is distinct from 'true'::jsonb
     or jsonb_typeof(p_attestation->'expiresAtMs') is distinct from 'number'
     or jsonb_typeof(p_attestation->'issuedAtMs') is distinct from 'number'
     or jsonb_typeof(p_window->'toMs') is distinct from 'number'
     or p_window->'fromMs' is distinct from p_attestation->'fromMs'
     or p_window->'toMs' is distinct from p_attestation->'toMs'
     then return; end if;
  if (p_attestation->>'expiresAtMs')::numeric<p_expires
     or (p_attestation->>'issuedAtMs')::numeric>v_now
     or (p_window->>'toMs')::numeric>(p_attestation->>'issuedAtMs')::numeric
     then return; end if;
  update public.admin_audit_control c
    set generation=v_generation+1,window=p_window,attestation=p_attestation
    where c.deployment=p_deployment and c.owner_id=p_owner and c.generation=p_expected
      and not c.enabled and c.key_id=p_key;
  if not found then raise exception 'audit publication update rejected'; end if;
  -- Existing row guard rejects non-monotonic generation/identity mutations.
  -- No key, enabled flag, other deployment or receipt ledger changes.
  return query select (v_generation+1)::text;
end;
$$;
revoke all on function public.admin_audit_publish_disabled(text,uuid,bigint,text,text,jsonb,jsonb,bigint) from public;

create function public.admin_audit_publication_current(
  p_deployment text,p_owner uuid,p_generation bigint,p_key text,p_fingerprint text,
  p_window jsonb,p_attestation jsonb,p_expires bigint
) returns table(matches boolean)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if pg_is_in_recovery() or p_deployment is null or p_owner is null or p_generation is null
     or p_generation<=1 or p_key is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_window is null or jsonb_typeof(p_window)<>'object' or octet_length(p_window::text)>4096
     or p_attestation is null or jsonb_typeof(p_attestation)<>'object' or octet_length(p_attestation::text)>4096
     or p_expires is null or p_expires<=floor(extract(epoch from clock_timestamp())*1000)::bigint
     then raise exception 'audit publication reconciliation unavailable' using errcode='22023'; end if;
  if not exists(select 1 from public.admin_audit_publisher_binding b
    where b.login_name=session_user and b.login_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled)
    then raise exception 'audit publication reconciliation unavailable' using errcode='42501'; end if;
  return query select exists(
    select 1 from public.admin_audit_control c join public.admin_audit_trusted_key k
      on k.deployment=c.deployment and k.key_id=c.key_id
    where c.deployment=p_deployment and c.owner_id=p_owner and c.generation=p_generation
      and not c.enabled and c.key_id=p_key and k.enabled and k.fingerprint=p_fingerprint
      and c.window=p_window and c.attestation=p_attestation
      and exists(select 1 from public.admin_audit_publication_approval a
        join public.admin_audit_publication_approver_binding ab
          on ab.login_name=a.approver_name and ab.login_oid=a.approver_oid
          and ab.deployment=a.deployment and ab.owner_id=a.owner_id
        join pg_catalog.pg_roles ar on ar.oid=ab.login_oid and ar.rolname=ab.login_name
        where a.deployment=p_deployment and a.owner_id=p_owner and a.expected_generation=p_generation-1
          and a.publisher_name=session_user and a.publisher_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
          and a.approver_name<>session_user and a.approver_oid<>a.publisher_oid and ab.enabled and not a.revoked
          and a.key_id=p_key and a.fingerprint=p_fingerprint and a.window=p_window and a.attestation=p_attestation
          and a.expires_ms=p_expires
          and not exists(select 1 from public.admin_audit_publisher_binding pb
            where pb.login_name=a.approver_name or pb.login_oid=a.approver_oid)
          and not exists(select 1 from public.admin_audit_publication_approver_binding other
            where other.login_name=session_user or other.login_oid=a.publisher_oid))
  );
end;
$$;
revoke all on function public.admin_audit_publication_current(text,uuid,bigint,text,text,jsonb,jsonb,bigint) from public;
commit;
-- No role or grant provisioning here. Before any activation:
-- * separate NOLOGIN non-superuser function owners and scoped publisher login;
-- * binding provisioned independently; revoke/direct table access reviewed;
-- * publisher has only function EXECUTE and narrow read-only mapped audit
--   projection privilege (review a protected view before real provisioning);
-- * writer definer may SELECT needed columns and UPDATE generation/window/
--   attestation; FOR SHARE needs narrow UPDATE privilege on binding/key;
--   reader definer SELECT only. No privileges to enable/change keys or roles;
-- * T32 independently mediated approval is required by the database. SQL does
--   not verify cryptography; an independently trusted approver must verify
--   both signatures and exact source rows. Publisher alone cannot register,
--   change or revoke approvals. No membership/SET ROLE paths or direct writes
--   to either binding, approval ledger or control tables. Use separate NOLOGIN
--   owners for registration, revocation, publication and read; narrow grants.
--   Approval ledger owner/guard owner cannot be either login. FOR SHARE
--   requires narrow UPDATE privilege for definer only; verify privilege matrix.
--   Do not provision using this file alone; extend preflight and test actual PG.
-- * no historical receipt: positive current match is not proof of who wrote
--   it or of prior commit; an absent/mismatched row cannot authorize retry.
),
  window jsonb not null check (jsonb_typeof(window)='object' and octet_length(window::text)<=4096),
  attestation jsonb not null check (jsonb_typeof(attestation)='object' and octet_length(attestation::text)<=4096),
  expires_ms bigint not null check (expires_ms>0),
  approver_name name not null,
  approver_oid oid not null,
  publisher_name name not null,
  publisher_oid oid not null,
  revoked boolean not null default false,
  primary key (deployment,expected_generation),
  foreign key (deployment,key_id) references public.admin_audit_trusted_key(deployment,key_id),
  check (approver_name<>publisher_name and approver_oid<>publisher_oid)
);
revoke all on public.admin_audit_publication_approver_binding,public.admin_audit_publication_approval from public;

create function public.admin_audit_publication_approval_guard() returns trigger
language plpgsql set search_path=pg_catalog as $
begin
  if TG_OP='DELETE' then raise exception 'audit approval deletion prohibited'; end if;
  if old.revoked or not new.revoked
     or (to_jsonb(old)-'revoked') is distinct from (to_jsonb(new)-'revoked')
     then raise exception 'audit approval mutation prohibited'; end if;
  return new;
end;
$;
create trigger admin_audit_publication_approval_guard_row
before update or delete on public.admin_audit_publication_approval
for each row execute function public.admin_audit_publication_approval_guard();
create trigger admin_audit_publication_approval_no_truncate
before truncate on public.admin_audit_publication_approval
for each statement execute function public.admin_audit_control_receipt_immutable();
revoke all on function public.admin_audit_publication_approval_guard() from public;

-- Trusted approver adapter verifies both signatures and the exact mapped rows.
-- This function mediates independent authority; it does not verify signatures.
create function public.admin_audit_register_publication(
  p_deployment text,p_owner uuid,p_expected bigint,p_publisher name,p_key text,p_fingerprint text,
  p_window jsonb,p_attestation jsonb,p_expires bigint
) returns table(approved_generation text)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $
declare
  v_approver oid;
  v_publisher oid;
  v_now bigint;
begin
  if pg_is_in_recovery() or p_deployment is null or p_owner is null
     or p_expected is null or p_expected<=0 or p_expected>=9223372036854775807
     or p_publisher is null or p_publisher=session_user
     or p_key is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}
  p_deployment text,p_owner uuid,p_expected bigint,p_key text,p_fingerprint text,
  p_window jsonb,p_attestation jsonb,p_expires bigint
) returns table(generation text)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  v_generation bigint;
  v_enabled boolean;
  v_key text;
  v_now bigint;
begin
  if pg_is_in_recovery() or p_deployment is null or p_owner is null
     or p_expected is null or p_expected<=0 or p_expected>=9223372036854775807
     or p_key is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_window is null or jsonb_typeof(p_window)<>'object' or octet_length(p_window::text)>4096
     or p_attestation is null or jsonb_typeof(p_attestation)<>'object' or octet_length(p_attestation::text)>4096
     or p_expires is null or p_expires<=0 then
    raise exception 'audit publication rejected' using errcode='22023';
  end if;
  -- Separate trusted administrator provisions this exact login name and OID.
  perform 1 from public.admin_audit_publisher_binding b
    where b.login_name=session_user and b.login_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled
    for share of b;
  if not found then
    raise exception 'audit publication rejected' using errcode='42501';
  end if;
  select c.generation,c.enabled,c.key_id into v_generation,v_enabled,v_key
    from public.admin_audit_control c where c.deployment=p_deployment and c.owner_id=p_owner for update;
  if not found or v_generation<>p_expected or v_enabled or v_key<>p_key then return; end if;
  perform 1 from public.admin_audit_trusted_key k
    where k.deployment=p_deployment and k.key_id=p_key and k.enabled and k.fingerprint=p_fingerprint
    for share of k;
  if not found then return; end if;
  -- Cryptographic signatures and independent approval are checked in the
  -- dedicated trusted offline adapter; this SQL function is NOT a verifier.
  -- No approval or key is generated here. Independently fence DB time after locks.
  v_now:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
  if p_expires<=v_now
     or p_attestation->>'schema' is distinct from 'admin-audit-evidence-v1'
     or p_attestation->>'deployment' is distinct from p_deployment
     or p_attestation->>'keyId' is distinct from p_key
     or p_attestation->>'coverage' is distinct from 'complete'
     or p_attestation->'writerProvenance' is distinct from 'true'::jsonb
     or p_attestation->'historicalAttribution' is distinct from 'true'::jsonb
     or p_attestation->'retentionVerified' is distinct from 'true'::jsonb
     or jsonb_typeof(p_attestation->'expiresAtMs') is distinct from 'number'
     or jsonb_typeof(p_attestation->'issuedAtMs') is distinct from 'number'
     or jsonb_typeof(p_window->'toMs') is distinct from 'number'
     or p_window->'fromMs' is distinct from p_attestation->'fromMs'
     or p_window->'toMs' is distinct from p_attestation->'toMs'
     then return; end if;
  if (p_attestation->>'expiresAtMs')::numeric<p_expires
     or (p_attestation->>'issuedAtMs')::numeric>v_now
     or (p_window->>'toMs')::numeric>(p_attestation->>'issuedAtMs')::numeric
     then return; end if;
  update public.admin_audit_control c
    set generation=v_generation+1,window=p_window,attestation=p_attestation
    where c.deployment=p_deployment and c.owner_id=p_owner and c.generation=p_expected
      and not c.enabled and c.key_id=p_key;
  if not found then raise exception 'audit publication update rejected'; end if;
  -- Existing row guard rejects non-monotonic generation/identity mutations.
  -- No key, enabled flag, other deployment or receipt ledger changes.
  return query select (v_generation+1)::text;
end;
$$;
revoke all on function public.admin_audit_publish_disabled(text,uuid,bigint,text,text,jsonb,jsonb,bigint) from public;

create function public.admin_audit_publication_current(
  p_deployment text,p_owner uuid,p_generation bigint,p_key text,p_fingerprint text,
  p_window jsonb,p_attestation jsonb,p_expires bigint
) returns table(matches boolean)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if pg_is_in_recovery() or p_deployment is null or p_owner is null or p_generation is null
     or p_generation<=1 or p_key is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_window is null or jsonb_typeof(p_window)<>'object' or octet_length(p_window::text)>4096
     or p_attestation is null or jsonb_typeof(p_attestation)<>'object' or octet_length(p_attestation::text)>4096
     or p_expires is null or p_expires<=floor(extract(epoch from clock_timestamp())*1000)::bigint
     then raise exception 'audit publication reconciliation unavailable' using errcode='22023'; end if;
  if not exists(select 1 from public.admin_audit_publisher_binding b
    where b.login_name=session_user and b.login_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled)
    then raise exception 'audit publication reconciliation unavailable' using errcode='42501'; end if;
  return query select exists(
    select 1 from public.admin_audit_control c join public.admin_audit_trusted_key k
      on k.deployment=c.deployment and k.key_id=c.key_id
    where c.deployment=p_deployment and c.owner_id=p_owner and c.generation=p_generation
      and not c.enabled and c.key_id=p_key and k.enabled and k.fingerprint=p_fingerprint
      and c.window=p_window and c.attestation=p_attestation
  );
end;
$$;
revoke all on function public.admin_audit_publication_current(text,uuid,bigint,text,text,jsonb,jsonb,bigint) from public;
commit;
-- No role or grant provisioning here. Before any activation:
-- * separate NOLOGIN non-superuser function owners and scoped publisher login;
-- * binding provisioned independently; revoke/direct table access reviewed;
-- * publisher has only function EXECUTE and narrow read-only mapped audit
--   projection privilege (review a protected view before real provisioning);
-- * writer definer may SELECT needed columns and UPDATE generation/window/
--   attestation; FOR SHARE needs narrow UPDATE privilege on binding/key;
--   reader definer SELECT only. No privileges to enable/change keys or roles;
-- * cryptographic approval is an application boundary, not a SQL proof.
--   Direct EXECUTE by a compromised publisher could bypass verification;
--   keep credentials isolated and require DB-side or independently mediated
--   enforcement before activation. Do not provision using this file alone.
-- * no historical receipt: positive current match is not proof of who wrote
--   it or of prior commit; an absent/mismatched row cannot authorize retry.

     or p_window is null or jsonb_typeof(p_window)<>'object' or octet_length(p_window::text)>4096
     or p_attestation is null or jsonb_typeof(p_attestation)<>'object' or octet_length(p_attestation::text)>4096
     or p_expires is null or p_expires<=0 then
    raise exception 'audit approval rejected' using errcode='22023';
  end if;
  select r.oid into v_approver from pg_catalog.pg_roles r where r.rolname=session_user;
  -- Publisher cannot act as approver even if incorrectly bound to both roles.
  if exists(select 1 from public.admin_audit_publisher_binding b
    where b.login_name=session_user or b.login_oid=v_approver)
    then raise exception 'audit approval rejected' using errcode='42501'; end if;
  select b.login_oid into v_publisher from public.admin_audit_publisher_binding b
    join pg_catalog.pg_roles r on r.oid=b.login_oid and r.rolname=b.login_name
    where b.login_name=p_publisher and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled
      and b.login_oid<>v_approver for share of b;
  if not found then return; end if;
  perform 1 from public.admin_audit_publication_approver_binding b
    where b.login_name=session_user and b.login_oid=v_approver
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled for share of b;
  if not found then raise exception 'audit approval rejected' using errcode='42501'; end if;
  if exists(select 1 from public.admin_audit_publication_approver_binding b
    where b.login_name=p_publisher or b.login_oid=v_publisher)
    then raise exception 'audit approval rejected' using errcode='42501'; end if;
  perform 1 from public.admin_audit_control c
    where c.deployment=p_deployment and c.owner_id=p_owner and c.generation=p_expected
      and not c.enabled and c.key_id=p_key for update of c;
  if not found then return; end if;
  perform 1 from public.admin_audit_trusted_key k
    where k.deployment=p_deployment and k.key_id=p_key and k.enabled and k.fingerprint=p_fingerprint for share of k;
  if not found then return; end if;
  v_now:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
  if p_expires<=v_now or p_attestation->>'schema' is distinct from 'admin-audit-evidence-v1'
     or p_attestation->>'deployment' is distinct from p_deployment
     or p_attestation->>'keyId' is distinct from p_key
     or p_attestation->>'coverage' is distinct from 'complete'
     or p_attestation->'writerProvenance' is distinct from 'true'::jsonb
     or p_attestation->'historicalAttribution' is distinct from 'true'::jsonb
     or p_attestation->'retentionVerified' is distinct from 'true'::jsonb
     or jsonb_typeof(p_attestation->'expiresAtMs') is distinct from 'number'
     or jsonb_typeof(p_attestation->'issuedAtMs') is distinct from 'number'
     or jsonb_typeof(p_window->'fromMs') is distinct from 'number'
     or jsonb_typeof(p_window->'toMs') is distinct from 'number'
     or p_window->'fromMs' is distinct from p_attestation->'fromMs'
     or p_window->'toMs' is distinct from p_attestation->'toMs' then return; end if;
  if (p_attestation->>'expiresAtMs')::numeric<p_expires
     or (p_attestation->>'issuedAtMs')::numeric>v_now
     or (p_window->>'toMs')::numeric>(p_attestation->>'issuedAtMs')::numeric
     or (p_window->>'fromMs')::numeric>=(p_window->>'toMs')::numeric then return; end if;
  -- One immutable approval per generation. No replacement even after revocation.
  insert into public.admin_audit_publication_approval
    (deployment,expected_generation,owner_id,key_id,fingerprint,window,attestation,expires_ms,
      approver_name,approver_oid,publisher_name,publisher_oid)
    values(p_deployment,p_expected,p_owner,p_key,p_fingerprint,p_window,p_attestation,p_expires,
      session_user,v_approver,p_publisher,v_publisher)
    on conflict (deployment,expected_generation) do nothing;
  if not found then return; end if;
  return query select p_expected::text;
end;
$;
revoke all on function public.admin_audit_register_publication(text,uuid,bigint,name,text,text,jsonb,jsonb,bigint) from public;

-- Deny-only operation. No signatures needed to revoke; never restores a row.
create function public.admin_audit_revoke_publication(
  p_deployment text,p_owner uuid,p_expected bigint
) returns table(revoked_generation text)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $
declare v_approver oid;
begin
  if pg_is_in_recovery() or p_deployment is null or p_owner is null or p_expected is null
     or p_expected<=0 or p_expected>=9223372036854775807
     then raise exception 'audit approval revocation rejected' using errcode='22023'; end if;
  select r.oid into v_approver from pg_catalog.pg_roles r where r.rolname=session_user;
  if exists(select 1 from public.admin_audit_publisher_binding b
    where b.login_name=session_user or b.login_oid=v_approver)
    then raise exception 'audit approval revocation rejected' using errcode='42501'; end if;
  perform 1 from public.admin_audit_publication_approver_binding b
    where b.login_name=session_user and b.login_oid=v_approver
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled for share of b;
  if not found then raise exception 'audit approval revocation rejected' using errcode='42501'; end if;
  update public.admin_audit_publication_approval a set revoked=true
    where a.deployment=p_deployment and a.owner_id=p_owner and a.expected_generation=p_expected
      and a.approver_name=session_user and a.approver_oid=v_approver and not a.revoked;
  if not found then return; end if;
  return query select p_expected::text;
end;
$;
revoke all on function public.admin_audit_revoke_publication(text,uuid,bigint) from public;

create function public.admin_audit_publish_disabled(
  p_deployment text,p_owner uuid,p_expected bigint,p_key text,p_fingerprint text,
  p_window jsonb,p_attestation jsonb,p_expires bigint
) returns table(generation text)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  v_generation bigint;
  v_enabled boolean;
  v_key text;
  v_now bigint;
begin
  if pg_is_in_recovery() or p_deployment is null or p_owner is null
     or p_expected is null or p_expected<=0 or p_expected>=9223372036854775807
     or p_key is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_window is null or jsonb_typeof(p_window)<>'object' or octet_length(p_window::text)>4096
     or p_attestation is null or jsonb_typeof(p_attestation)<>'object' or octet_length(p_attestation::text)>4096
     or p_expires is null or p_expires<=0 then
    raise exception 'audit publication rejected' using errcode='22023';
  end if;
  -- Separate trusted administrator provisions this exact login name and OID.
  perform 1 from public.admin_audit_publisher_binding b
    where b.login_name=session_user and b.login_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled
    for share of b;
  if not found then
    raise exception 'audit publication rejected' using errcode='42501';
  end if;
  select c.generation,c.enabled,c.key_id into v_generation,v_enabled,v_key
    from public.admin_audit_control c where c.deployment=p_deployment and c.owner_id=p_owner for update;
  if not found or v_generation<>p_expected or v_enabled or v_key<>p_key then return; end if;
  perform 1 from public.admin_audit_trusted_key k
    where k.deployment=p_deployment and k.key_id=p_key and k.enabled and k.fingerprint=p_fingerprint
    for share of k;
  if not found then return; end if;
  -- Cryptographic signatures and independent approval are checked in the
  -- dedicated trusted offline adapter; this SQL function is NOT a verifier.
  -- No approval or key is generated here. Independently fence DB time after locks.
  v_now:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
  if p_expires<=v_now
     or p_attestation->>'schema' is distinct from 'admin-audit-evidence-v1'
     or p_attestation->>'deployment' is distinct from p_deployment
     or p_attestation->>'keyId' is distinct from p_key
     or p_attestation->>'coverage' is distinct from 'complete'
     or p_attestation->'writerProvenance' is distinct from 'true'::jsonb
     or p_attestation->'historicalAttribution' is distinct from 'true'::jsonb
     or p_attestation->'retentionVerified' is distinct from 'true'::jsonb
     or jsonb_typeof(p_attestation->'expiresAtMs') is distinct from 'number'
     or jsonb_typeof(p_attestation->'issuedAtMs') is distinct from 'number'
     or jsonb_typeof(p_window->'toMs') is distinct from 'number'
     or p_window->'fromMs' is distinct from p_attestation->'fromMs'
     or p_window->'toMs' is distinct from p_attestation->'toMs'
     then return; end if;
  if (p_attestation->>'expiresAtMs')::numeric<p_expires
     or (p_attestation->>'issuedAtMs')::numeric>v_now
     or (p_window->>'toMs')::numeric>(p_attestation->>'issuedAtMs')::numeric
     then return; end if;
  update public.admin_audit_control c
    set generation=v_generation+1,window=p_window,attestation=p_attestation
    where c.deployment=p_deployment and c.owner_id=p_owner and c.generation=p_expected
      and not c.enabled and c.key_id=p_key;
  if not found then raise exception 'audit publication update rejected'; end if;
  -- Existing row guard rejects non-monotonic generation/identity mutations.
  -- No key, enabled flag, other deployment or receipt ledger changes.
  return query select (v_generation+1)::text;
end;
$$;
revoke all on function public.admin_audit_publish_disabled(text,uuid,bigint,text,text,jsonb,jsonb,bigint) from public;

create function public.admin_audit_publication_current(
  p_deployment text,p_owner uuid,p_generation bigint,p_key text,p_fingerprint text,
  p_window jsonb,p_attestation jsonb,p_expires bigint
) returns table(matches boolean)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if pg_is_in_recovery() or p_deployment is null or p_owner is null or p_generation is null
     or p_generation<=1 or p_key is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_window is null or jsonb_typeof(p_window)<>'object' or octet_length(p_window::text)>4096
     or p_attestation is null or jsonb_typeof(p_attestation)<>'object' or octet_length(p_attestation::text)>4096
     or p_expires is null or p_expires<=floor(extract(epoch from clock_timestamp())*1000)::bigint
     then raise exception 'audit publication reconciliation unavailable' using errcode='22023'; end if;
  if not exists(select 1 from public.admin_audit_publisher_binding b
    where b.login_name=session_user and b.login_oid=(select r.oid from pg_catalog.pg_roles r where r.rolname=session_user)
      and b.deployment=p_deployment and b.owner_id=p_owner and b.enabled)
    then raise exception 'audit publication reconciliation unavailable' using errcode='42501'; end if;
  return query select exists(
    select 1 from public.admin_audit_control c join public.admin_audit_trusted_key k
      on k.deployment=c.deployment and k.key_id=c.key_id
    where c.deployment=p_deployment and c.owner_id=p_owner and c.generation=p_generation
      and not c.enabled and c.key_id=p_key and k.enabled and k.fingerprint=p_fingerprint
      and c.window=p_window and c.attestation=p_attestation
  );
end;
$$;
revoke all on function public.admin_audit_publication_current(text,uuid,bigint,text,text,jsonb,jsonb,bigint) from public;
commit;
-- No role or grant provisioning here. Before any activation:
-- * separate NOLOGIN non-superuser function owners and scoped publisher login;
-- * binding provisioned independently; revoke/direct table access reviewed;
-- * publisher has only function EXECUTE and narrow read-only mapped audit
--   projection privilege (review a protected view before real provisioning);
-- * writer definer may SELECT needed columns and UPDATE generation/window/
--   attestation; FOR SHARE needs narrow UPDATE privilege on binding/key;
--   reader definer SELECT only. No privileges to enable/change keys or roles;
-- * cryptographic approval is an application boundary, not a SQL proof.
--   Direct EXECUTE by a compromised publisher could bypass verification;
--   keep credentials isolated and require DB-side or independently mediated
--   enforcement before activation. Do not provision using this file alone.
-- * no historical receipt: positive current match is not proof of who wrote
--   it or of prior commit; an absent/mismatched row cannot authorize retry.
