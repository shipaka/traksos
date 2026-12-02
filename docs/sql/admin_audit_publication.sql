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
