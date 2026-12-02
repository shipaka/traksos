-- CANDIDATE ONLY. Requires Q and J, private schema, NOLOGIN owner.
-- Independent reviewer inserts attestations; selector cannot manufacture one.
-- No roles or grants installed by this script.
create table ltv_security.ltv_comparison_attestations (
  bundle_id text primary key,
  scope_id text not null,
  attestation_ref text not null unique check(attestation_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  review_digest text not null check(review_digest ~ '^[0-9a-f]{64}$'),
  inventory_digest text not null check(inventory_digest ~ '^[0-9a-f]{64}$'),
  review_count integer not null check(review_count between 0 and 2000),
  member_count integer not null check(member_count between 0 and 5000),
  revenue_count integer not null check(revenue_count between 0 and 20000),
  cost_count integer not null check(cost_count between 0 and 20000),
  valid_until_ms bigint not null check(valid_until_ms between 1 and 8640000000000000),
  reviewed_at timestamptz not null default clock_timestamp(),
  foreign key(bundle_id,scope_id) references ltv_security.ltv_comparison_bundles(bundle_id,scope_id),
  check(revenue_count+cost_count<=20000),
  check(valid_until_ms>floor(extract(epoch from reviewed_at)*1000))
);
create table ltv_security.ltv_comparison_attestation_revocations (
  bundle_id text primary key references ltv_security.ltv_comparison_attestations(bundle_id),
  revocation_ref text not null unique check(revocation_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  revoked_at timestamptz not null default clock_timestamp()
);
create trigger ltv_comparison_attestation_immutable before update or delete or truncate
 on ltv_security.ltv_comparison_attestations for each statement execute function ltv_security.reject_ltv_release_rewrite();
create trigger ltv_comparison_attestation_revocation_immutable before update or delete or truncate
 on ltv_security.ltv_comparison_attestation_revocations for each statement execute function ltv_security.reject_ltv_release_rewrite();

-- Preserve Q columns and resolve latest generation BEFORE checking validity.
-- A revoked attestation is never visible again, even if a selector raced it.
create or replace view ltv_security.current_ltv_comparison as
select e.scope_id,e.generation,e.bundle_id,e.review_digest,e.inventory_digest,e.review_count,
 e.member_count,e.revenue_count,e.cost_count,e.valid_until_ms,
 b.scope,b.observation_digest,b.review_revision,b.inventory_revision,b.review_rows,b.inventory
from (select distinct on(scope_id) * from ltv_security.ltv_comparison_events order by scope_id,generation desc) e
join ltv_security.ltv_comparison_bundles b on b.bundle_id=e.bundle_id and b.scope_id=e.scope_id
join ltv_security.ltv_comparison_attestations a on a.bundle_id=e.bundle_id and a.scope_id=e.scope_id
where not pg_is_in_recovery() and e.recorded_at<=clock_timestamp()
 and a.reviewed_at<=e.recorded_at and e.valid_until_ms>floor(extract(epoch from clock_timestamp())*1000)
 and e.review_digest=a.review_digest and e.inventory_digest=a.inventory_digest
 and e.review_count=a.review_count and e.member_count=a.member_count
 and e.revenue_count=a.revenue_count and e.cost_count=a.cost_count and e.valid_until_ms=a.valid_until_ms
 and jsonb_array_length(b.review_rows)=e.review_count
 and jsonb_array_length(b.inventory->'members')=e.member_count
 and jsonb_array_length(b.inventory->'revenue')=e.revenue_count
 and jsonb_array_length(b.inventory->'costs')=e.cost_count
 and not exists(select 1 from ltv_security.ltv_comparison_attestation_revocations r where r.bundle_id=a.bundle_id);

-- Private helper; same transaction-scoped lock for selector and stop.
-- READ COMMITTED is required so the generation read follows lock acquisition.
create function ltv_security.next_ltv_comparison_generation(p_scope_id text,p_expected bigint)
returns bigint language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare previous_generation bigint;
begin
  if p_scope_id is null or p_scope_id !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_expected is null or p_expected<0
    or current_setting('transaction_isolation')<>'read committed' or pg_is_in_recovery()
  then raise exception 'invalid comparison transaction'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ltv-comparison-v1:'||p_scope_id,0));
  select coalesce(max(generation),0) into previous_generation
    from ltv_security.ltv_comparison_events where scope_id=p_scope_id;
  if previous_generation<>p_expected then
    raise exception 'stale comparison generation' using errcode='40001';
  end if;
  if previous_generation=9223372036854775807 then raise exception 'comparison generation exhausted'; end if;
  return previous_generation+1;
end;
$$;

create function ltv_security.select_ltv_comparison(p_scope_id text,p_expected bigint,p_bundle_id text,p_selection_ref text)
returns bigint language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare next_generation bigint;
declare a ltv_security.ltv_comparison_attestations%rowtype;
begin
  if p_bundle_id is null or p_bundle_id !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_selection_ref is null or p_selection_ref !~ '^[A-Za-z0-9_.:-]{1,128}$'
  then raise exception 'invalid comparison selection'; end if;
  next_generation:=ltv_security.next_ltv_comparison_generation(p_scope_id,p_expected);
  select att.* into a from ltv_security.ltv_comparison_attestations att
    join ltv_security.ltv_comparison_bundles b on b.bundle_id=att.bundle_id and b.scope_id=att.scope_id
    where att.bundle_id=p_bundle_id and att.scope_id=p_scope_id
      and att.reviewed_at<=clock_timestamp()
      and att.valid_until_ms>floor(extract(epoch from clock_timestamp())*1000)
      and jsonb_array_length(b.review_rows)=att.review_count
      and jsonb_array_length(b.inventory->'members')=att.member_count
      and jsonb_array_length(b.inventory->'revenue')=att.revenue_count
      and jsonb_array_length(b.inventory->'costs')=att.cost_count
      and not exists(select 1 from ltv_security.ltv_comparison_attestation_revocations r where r.bundle_id=att.bundle_id)
      and not exists(select 1 from ltv_security.ltv_comparison_events e where e.bundle_id=att.bundle_id);
  if not found then raise exception 'comparison bundle not selectable'; end if;
  insert into ltv_security.ltv_comparison_events(scope_id,generation,bundle_id,review_ref,
    review_digest,inventory_digest,review_count,member_count,revenue_count,cost_count,valid_until_ms)
  values(p_scope_id,next_generation,a.bundle_id,p_selection_ref,a.review_digest,a.inventory_digest,
    a.review_count,a.member_count,a.revenue_count,a.cost_count,a.valid_until_ms);
  return next_generation;
end;
$$;

-- Stop is deliberately independent of selection permission. No payload and
-- no approval required to stop. A stale stop must retry after explicit review.
create function ltv_security.stop_ltv_comparison(p_scope_id text,p_expected bigint,p_stop_ref text)
returns bigint language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare next_generation bigint;
begin
  if p_stop_ref is null or p_stop_ref !~ '^[A-Za-z0-9_.:-]{1,128}$'
  then raise exception 'invalid comparison stop'; end if;
  next_generation:=ltv_security.next_ltv_comparison_generation(p_scope_id,p_expected);
  insert into ltv_security.ltv_comparison_events(scope_id,generation,review_ref)
  values(p_scope_id,next_generation,p_stop_ref);
  return next_generation;
end;
$$;
revoke all on ltv_security.ltv_comparison_attestations,
 ltv_security.ltv_comparison_attestation_revocations,ltv_security.current_ltv_comparison from public;
revoke all on function ltv_security.next_ltv_comparison_generation(text,bigint),
 ltv_security.select_ltv_comparison(text,bigint,text,text),
 ltv_security.stop_ltv_comparison(text,bigint,text) from public;
-- Deployment only: separate publisher INSERT bundles, reviewer INSERT
-- attestations, selector EXECUTE select, revoker INSERT revocations and/or
-- EXECUTE stop, dedicated reader Q functions. No direct INSERT events,
-- no helper EXECUTE for any runtime role, no shared ownership or role inheritance.
-- Independent review MUST recompute N/K digests and validate evidence before
-- attesting. These SQL functions verify binding/count/state, not bank evidence.
