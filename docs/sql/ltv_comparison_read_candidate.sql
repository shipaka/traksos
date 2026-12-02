-- CANDIDATE ONLY. Install only after independent ACL/PG review.
-- Requires existing private ltv_security schema and reject_ltv_release_rewrite().
-- These are frozen review inputs, NOT a ledger or a new financial source.
create table ltv_security.ltv_comparison_bundles (
  bundle_id text primary key check(bundle_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  scope_id text not null check(scope_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  scope jsonb not null check(jsonb_typeof(scope)='object' and octet_length(scope::text)<=2048
    and coalesce(scope->>'scopeId'=scope_id,false)),
  observation_digest text not null check(observation_digest ~ '^[0-9a-f]{64}$'),
  review_revision text not null check(review_revision ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  inventory_revision text not null check(inventory_revision ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  review_rows jsonb not null check(jsonb_typeof(review_rows)='array' and jsonb_array_length(review_rows)<=2000
    and octet_length(review_rows::text)<=2097152),
  inventory jsonb not null check(jsonb_typeof(inventory)='object' and octet_length(inventory::text)<=8388608
    and coalesce(jsonb_typeof(inventory->'members')='array'
      and jsonb_typeof(inventory->'revenue')='array' and jsonb_typeof(inventory->'costs')='array',false)
    and jsonb_array_length(inventory->'members')<=5000
    and jsonb_array_length(inventory->'revenue')+jsonb_array_length(inventory->'costs')<=20000
    and coalesce(inventory->'scope'=scope and inventory->>'revision'=inventory_revision,false)),
  unique(bundle_id,scope_id)
);
-- Independent approval/stop stream. No direct runtime INSERT. The writer
-- is not implemented: require serialized compare-and-append, monotonic
-- generation and independently reviewed decisions before provisioning.
create table ltv_security.ltv_comparison_events (
  scope_id text not null check(scope_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  generation bigint not null check(generation>0),
  bundle_id text unique,
  review_ref text not null unique check(review_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  review_digest text check(review_digest ~ '^[0-9a-f]{64}$'),
  inventory_digest text check(inventory_digest ~ '^[0-9a-f]{64}$'),
  review_count integer check(review_count between 0 and 2000),
  member_count integer check(member_count between 0 and 5000),
  revenue_count integer check(revenue_count between 0 and 20000),
  cost_count integer check(cost_count between 0 and 20000),
  valid_until_ms bigint check(valid_until_ms between 1 and 8640000000000000),
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(scope_id,generation),
  foreign key(bundle_id,scope_id) references ltv_security.ltv_comparison_bundles(bundle_id,scope_id),
  check((bundle_id is null and review_digest is null and inventory_digest is null
    and review_count is null and member_count is null and revenue_count is null and cost_count is null and valid_until_ms is null)
    or (bundle_id is not null and review_digest is not null and inventory_digest is not null
    and review_count is not null and member_count is not null and revenue_count is not null and cost_count is not null
    and revenue_count+cost_count<=20000 and valid_until_ms is not null
    and valid_until_ms>floor(extract(epoch from recorded_at)*1000)))
);
create trigger ltv_comparison_bundle_immutable before update or delete or truncate on ltv_security.ltv_comparison_bundles
for each statement execute function ltv_security.reject_ltv_release_rewrite();
create trigger ltv_comparison_event_immutable before update or delete or truncate on ltv_security.ltv_comparison_events
for each statement execute function ltv_security.reject_ltv_release_rewrite();

-- Resolve latest event first, including stop or expired events; never fall back.
create view ltv_security.current_ltv_comparison as
select e.scope_id,e.generation,e.bundle_id,e.review_digest,e.inventory_digest,e.review_count,
 e.member_count,e.revenue_count,e.cost_count,e.valid_until_ms,
 b.scope,b.observation_digest,b.review_revision,b.inventory_revision,b.review_rows,b.inventory
from (select distinct on(scope_id) * from ltv_security.ltv_comparison_events order by scope_id,generation desc) e
join ltv_security.ltv_comparison_bundles b on b.bundle_id=e.bundle_id and b.scope_id=e.scope_id
where not pg_is_in_recovery() and e.recorded_at<=clock_timestamp()
 and e.valid_until_ms>floor(extract(epoch from clock_timestamp())*1000)
 and jsonb_array_length(b.review_rows)=e.review_count
 and jsonb_array_length(b.inventory->'members')=e.member_count
 and jsonb_array_length(b.inventory->'revenue')=e.revenue_count
 and jsonb_array_length(b.inventory->'costs')=e.cost_count;

create function ltv_security.read_ltv_comparison_pin(p_scope jsonb,p_digest text)
returns jsonb language sql security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('scope',scope,'observationDigest',observation_digest,
 'generation',generation::text,'validUntilMs',valid_until_ms,'reviewRevision',review_revision,
 'reviewDigest',review_digest,'reviewCount',review_count,'inventoryRevision',inventory_revision,
 'inventoryDigest',inventory_digest,'memberCount',member_count,'revenueCount',revenue_count,'costCount',cost_count)
 from ltv_security.current_ltv_comparison
 where scope_id=p_scope->>'scopeId' and scope=p_scope and observation_digest=p_digest
$$;
create function ltv_security.read_ltv_comparison_reviews(p_scope jsonb,p_digest text,p_revision text,p_limit integer)
returns jsonb language sql security definer set search_path=pg_catalog,pg_temp as $$
 select review_rows from ltv_security.current_ltv_comparison
 where scope_id=p_scope->>'scopeId' and scope=p_scope and observation_digest=p_digest
 and review_revision=p_revision and p_limit between 1 and 2001 and review_count<p_limit
$$;
create function ltv_security.read_ltv_comparison_inventory(p_scope jsonb,p_digest text,p_revision text,
 p_members integer,p_revenue integer,p_costs integer)
returns jsonb language sql security definer set search_path=pg_catalog,pg_temp as $$
 select inventory from ltv_security.current_ltv_comparison
 where scope_id=p_scope->>'scopeId' and scope=p_scope and observation_digest=p_digest
 and inventory_revision=p_revision and p_members between 1 and 5001 and p_revenue between 1 and 20001
 and p_costs between 1 and 20001 and p_revenue+p_costs<=20002
 and member_count<p_members and revenue_count<p_revenue and cost_count<p_costs
$$;
revoke all on ltv_security.ltv_comparison_bundles,ltv_security.ltv_comparison_events,
 ltv_security.current_ltv_comparison from public;
revoke all on function ltv_security.read_ltv_comparison_pin(jsonb,text),
 ltv_security.read_ltv_comparison_reviews(jsonb,text,text,integer),
 ltv_security.read_ltv_comparison_inventory(jsonb,text,text,integer,integer,integer) from public;
-- No grants here. Dedicated trusted internal reader only, not public app
-- login. Restrict its scope through independent authorization in composition.
-- Owner/DDL, restore, role membership, writer serialization, review refs,
-- and retention policy require operational review before installation.
