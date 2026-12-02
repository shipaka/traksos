-- Candidate only. No policy row, runtime grants or activation.
-- All worker guard connections must use the SAME primary database.
create table ltv_security.ltv_receipt_cluster_policy (
  singleton boolean primary key check(singleton),
  enabled boolean not null default false,
  slot_count integer not null check(slot_count between 1 and 16)
);

-- Dedicated two-int advisory namespaces. Reserve in deployment inventory:
-- 1876403210 actor hash, 1876403211 global numbered slots.
-- Hash collisions conservatively serialize distinct operators.
create function ltv_security.acquire_ltv_receipt_slot(p_actor text)
returns integer language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
declare p ltv_security.ltv_receipt_cluster_policy%rowtype;
declare i integer;
begin
  if pg_is_in_recovery() or p_actor is null or p_actor !~ '^[0-9a-f]{64}$'
    or current_setting('transaction_isolation')<>'read committed'
  then return null; end if;
  -- Prevent policy edits during any acquired operation, no wait on maintenance.
  select * into p from ltv_security.ltv_receipt_cluster_policy
    where singleton=true for share nowait;
  if not found or not p.enabled then return null; end if;
  if not pg_try_advisory_xact_lock(1876403210,hashtext(p_actor)) then return null; end if;
  for i in 1..p.slot_count loop
    if pg_try_advisory_xact_lock(1876403211,i) then return i; end if;
  end loop;
  return null;
end;
$$;

-- Check the same backend's two granted locks without reacquiring them.
-- Dedicated guard session must not hold any session-level advisory locks.
create function ltv_security.holds_ltv_receipt_slot(p_actor text,p_slot integer)
returns boolean language sql security definer
set search_path=pg_catalog,pg_temp as $$
  select coalesce(not pg_is_in_recovery()
    and p_actor ~ '^[0-9a-f]{64}$' and p_slot between 1 and 16
    and exists(select 1 from ltv_security.ltv_receipt_cluster_policy
      where singleton and enabled and p_slot<=slot_count)
    and exists(select 1 from pg_locks
      where locktype='advisory' and pid=pg_backend_pid() and granted
      and mode='ExclusiveLock' and objsubid=2
      and database=(select oid from pg_database where datname=current_database())
      and classid::bigint=1876403210
      and objid::bigint=(hashtext(p_actor)::bigint & 4294967295::bigint))
    and exists(select 1 from pg_locks
      where locktype='advisory' and pid=pg_backend_pid() and granted
      and mode='ExclusiveLock' and objsubid=2
      and database=(select oid from pg_database where datname=current_database())
      and classid::bigint=1876403211 and objid::bigint=p_slot),false)
$$;

revoke all on ltv_security.ltv_receipt_cluster_policy from public;
revoke all on function ltv_security.acquire_ltv_receipt_slot(text),
 ltv_security.holds_ltv_receipt_slot(text,integer) from public;
-- Grant only to a dedicated guard runtime after review. No direct policy DML.
-- Transaction ends release locks automatically, never release by lease timer.
-- Failed acquisition may hold the actor lock until its immediate tx completion.
-- This is coordination on one healthy primary, NOT a split-brain/failover fence.
