-- Candidate only. Install in isolated PG after owner/role review.
-- No policy row or runtime grants are created by this script.
create table ltv_security.ltv_receipt_budget_policy (
  singleton boolean primary key check(singleton),
  enabled boolean not null default false,
  window_seconds integer not null check(window_seconds between 60 and 3600),
  global_limit integer not null check(global_limit between 1 and 5000),
  actor_limit integer not null check(actor_limit between 1 and global_limit),
  bucket bigint check(bucket>=0),
  used integer not null default 0 check(used between 0 and 5000),
  check(bucket is not null or used=0)
);
create table ltv_security.ltv_receipt_budget_actors (
  actor_digest text primary key check(actor_digest ~ '^[0-9a-f]{64}$'),
  used integer not null check(used between 1 and 5000)
);

-- Global row lock serializes rollover and both counters.
-- Caller provides a stable pseudonymous actor key from trusted auth,
-- never a browser-chosen key, and the exact batch item count.
create function ltv_security.reserve_ltv_receipt_budget(p_actor text,p_cost integer)
returns boolean language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
declare
  p ltv_security.ltv_receipt_budget_policy%rowtype;
  current_bucket bigint;
  actor_used integer;
begin
  if pg_is_in_recovery() or p_actor is null or p_actor !~ '^[0-9a-f]{64}$'
    or p_cost is null or p_cost not between 1 and 25
  then return false; end if;
  select * into p from ltv_security.ltv_receipt_budget_policy
    where singleton=true for update;
  if not found or not p.enabled then return false; end if;
  current_bucket:=floor(extract(epoch from clock_timestamp())/p.window_seconds)::bigint;
  if current_bucket<0 or (p.bucket is not null and current_bucket<p.bucket)
  then return false; end if;
  if p.bucket is null or current_bucket>p.bucket then
    delete from ltv_security.ltv_receipt_budget_actors;
    update ltv_security.ltv_receipt_budget_policy set bucket=current_bucket,used=0
      where singleton=true;
    p.used:=0;
  end if;
  select used into actor_used from ltv_security.ltv_receipt_budget_actors
    where actor_digest=p_actor;
  actor_used:=coalesce(actor_used,0);
  if p.used+p_cost>p.global_limit or actor_used+p_cost>p.actor_limit
  then return false; end if;
  insert into ltv_security.ltv_receipt_budget_actors(actor_digest,used)
    values(p_actor,p_cost)
    on conflict(actor_digest) do update set used=ltv_security.ltv_receipt_budget_actors.used+excluded.used;
  update ltv_security.ltv_receipt_budget_policy set used=p.used+p_cost where singleton=true;
  return true;
end;
$$;
revoke all on ltv_security.ltv_receipt_budget_policy,ltv_security.ltv_receipt_budget_actors from public;
revoke all on function ltv_security.reserve_ltv_receipt_budget(text,integer) from public;
-- Dedicated budget executor role, separate from historical read and all
-- publisher/reviewer/selector/revoker roles. No direct table privileges.
-- Provision explicit limits before enabling; never change window semantics
-- in place with live counters. Disable and review controlled reset first.
-- Fixed windows admit bursts at boundaries; not a concurrency semaphore.
-- No refund on later denial/failure; current-window actor rows bounded by
-- global item budget, removed on next forward rollover under same lock.
