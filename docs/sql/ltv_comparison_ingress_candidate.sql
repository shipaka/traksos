-- CANDIDATE ONLY: after J/Q/R. No grants, no active migration.
-- Trusted independent principals only; never grant direct table DML.
create function ltv_security.lock_ltv_comparison_ingress(p_scope_id text)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if p_scope_id is null or p_scope_id !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or current_setting('transaction_isolation')<>'read committed' or pg_is_in_recovery()
  then raise exception 'invalid comparison transaction'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ltv-comparison-v1:'||p_scope_id,0));
end;
$$;

create function ltv_security.publish_ltv_comparison_bundle(p_scope_id text,p_bundle_id text,
 p_scope jsonb,p_digest text,p_review_revision text,p_inventory_revision text,
 p_reviews jsonb,p_inventory jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  perform ltv_security.lock_ltv_comparison_ingress(p_scope_id);
  if p_scope is null or jsonb_typeof(p_scope)<>'object'
    or (p_scope->>'scopeId') is distinct from p_scope_id
    or p_bundle_id is null or p_bundle_id !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
    or p_review_revision is null or p_review_revision !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_inventory_revision is null or p_inventory_revision !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_reviews is null or jsonb_typeof(p_reviews)<>'array'
    or p_inventory is null or jsonb_typeof(p_inventory)<>'object'
    or (p_inventory->'scope') is distinct from p_scope
    or (p_inventory->>'revision') is distinct from p_inventory_revision
  then raise exception 'invalid comparison package'; end if;
  -- Q enforces size, array and row limits. No replacement or silent retry.
  insert into ltv_security.ltv_comparison_bundles(bundle_id,scope_id,scope,observation_digest,
    review_revision,inventory_revision,review_rows,inventory)
  values(p_bundle_id,p_scope_id,p_scope,p_digest,p_review_revision,p_inventory_revision,p_reviews,p_inventory);
end;
$$;

-- Caller supplies independently computed commitments, not counts or timestamp.
create function ltv_security.attest_ltv_comparison_bundle(p_scope_id text,p_bundle_id text,
 p_ref text,p_review_digest text,p_inventory_digest text,p_valid_until_ms bigint)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b ltv_security.ltv_comparison_bundles%rowtype;
declare reviewed timestamptz;
begin
  perform ltv_security.lock_ltv_comparison_ingress(p_scope_id);
  if p_bundle_id is null or p_bundle_id !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_ref is null or p_ref !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_review_digest is null or p_review_digest !~ '^[0-9a-f]{64}$'
    or p_inventory_digest is null or p_inventory_digest !~ '^[0-9a-f]{64}$'
  then raise exception 'invalid comparison attestation'; end if;
  select * into b from ltv_security.ltv_comparison_bundles
    where bundle_id=p_bundle_id and scope_id=p_scope_id;
  if not found then raise exception 'comparison package unavailable'; end if;
  reviewed:=clock_timestamp();
  if p_valid_until_ms is null or p_valid_until_ms<=floor(extract(epoch from reviewed)*1000)
    or p_valid_until_ms>8640000000000000
  then raise exception 'invalid comparison expiry'; end if;
  insert into ltv_security.ltv_comparison_attestations(bundle_id,scope_id,attestation_ref,
    review_digest,inventory_digest,review_count,member_count,revenue_count,cost_count,valid_until_ms,reviewed_at)
  values(b.bundle_id,b.scope_id,p_ref,p_review_digest,p_inventory_digest,
    jsonb_array_length(b.review_rows),jsonb_array_length(b.inventory->'members'),
    jsonb_array_length(b.inventory->'revenue'),jsonb_array_length(b.inventory->'costs'),
    p_valid_until_ms,reviewed);
end;
$$;

-- Uses the same scope lock as selection, stop and attestation. Exact retry
-- is a no-op only for an already recorded identical revocation.
create function ltv_security.revoke_ltv_comparison_bundle(p_scope_id text,p_bundle_id text,p_ref text)
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare prior text;
begin
  perform ltv_security.lock_ltv_comparison_ingress(p_scope_id);
  if p_bundle_id is null or p_bundle_id !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_ref is null or p_ref !~ '^[A-Za-z0-9_.:-]{1,128}$'
  then raise exception 'invalid comparison revocation'; end if;
  if not exists(select 1 from ltv_security.ltv_comparison_attestations
      where bundle_id=p_bundle_id and scope_id=p_scope_id)
  then raise exception 'comparison attestation unavailable'; end if;
  select revocation_ref into prior from ltv_security.ltv_comparison_attestation_revocations
    where bundle_id=p_bundle_id;
  if found then
    if prior=p_ref then return false; end if;
    raise exception 'comparison already revoked';
  end if;
  insert into ltv_security.ltv_comparison_attestation_revocations(bundle_id,revocation_ref,revoked_at)
  values(p_bundle_id,p_ref,clock_timestamp());
  return true;
end;
$$;

revoke all on function ltv_security.lock_ltv_comparison_ingress(text),
 ltv_security.publish_ltv_comparison_bundle(text,text,jsonb,text,text,text,jsonb,jsonb),
 ltv_security.attest_ltv_comparison_bundle(text,text,text,text,text,bigint),
 ltv_security.revoke_ltv_comparison_bundle(text,text,text) from public;
-- Deployment review: distinct publisher/reviewer/revoker EXECUTE only;
-- no grant on internal lock helper, no direct DML or shared owner membership.
