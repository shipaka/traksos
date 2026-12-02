-- Disposable isolated PostgreSQL only. Run after admission U as test owner.
-- psql -X -v ON_ERROR_STOP=1 -f this-file.sql
begin isolation level read committed;
do $$
declare a text:=repeat('a',64);
declare b text:=repeat('b',64);
declare c text:=repeat('c',64);
declare initial_bucket bigint;
declare actual_bucket bigint;
declare total integer;
begin
  if pg_is_in_recovery() or exists(select 1 from ltv_security.ltv_receipt_budget_policy)
    or exists(select 1 from ltv_security.ltv_receipt_budget_actors)
  then raise exception 'FIXTURE REFUSED: expected empty disposable primary'; end if;
  -- 1. No policy means unavailable.
  if ltv_security.reserve_ltv_receipt_budget(a,1) is distinct from false
  then raise exception 'TEST FAILED: missing policy'; end if;
  insert into ltv_security.ltv_receipt_budget_policy(singleton,enabled,window_seconds,global_limit,actor_limit)
    values(true,false,3600,5,3);
  -- 2. Disabled policy never charges.
  if ltv_security.reserve_ltv_receipt_budget(a,1) is distinct from false
    or exists(select 1 from ltv_security.ltv_receipt_budget_actors)
  then raise exception 'TEST FAILED: disabled policy'; end if;
  update ltv_security.ltv_receipt_budget_policy set enabled=true;
  -- 3. Invalid actor and costs fail closed.
  if ltv_security.reserve_ltv_receipt_budget('bad',1) is distinct from false
    or ltv_security.reserve_ltv_receipt_budget(null,1) is distinct from false
    or ltv_security.reserve_ltv_receipt_budget(a,0) is distinct from false
    or ltv_security.reserve_ltv_receipt_budget(a,26) is distinct from false
    or ltv_security.reserve_ltv_receipt_budget(a,null) is distinct from false
  then raise exception 'TEST FAILED: invalid reservation'; end if;
  -- Avoid flaky boundary assertions; rerun the disposable fixture if too close.
  if mod(floor(extract(epoch from clock_timestamp()))::bigint,3600)>3590
  then raise exception 'FIXTURE REFUSED: near bucket boundary'; end if;
  -- 4. Charge exact costs, enforce actor and global caps.
  if ltv_security.reserve_ltv_receipt_budget(a,3) is distinct from true
    or ltv_security.reserve_ltv_receipt_budget(a,1) is distinct from false
    or ltv_security.reserve_ltv_receipt_budget(b,2) is distinct from true
    or ltv_security.reserve_ltv_receipt_budget(c,1) is distinct from false
  then raise exception 'TEST FAILED: budget caps'; end if;
  select bucket,used into initial_bucket,total from ltv_security.ltv_receipt_budget_policy where singleton;
  if total is distinct from 5
    or (select used from ltv_security.ltv_receipt_budget_actors where actor_digest=a) is distinct from 3
    or (select used from ltv_security.ltv_receipt_budget_actors where actor_digest=b) is distinct from 2
    or exists(select 1 from ltv_security.ltv_receipt_budget_actors where actor_digest=c)
  then raise exception 'TEST FAILED: denied reservation changed counters'; end if;
  -- 5. Simulated backwards clock (future stored bucket) cannot reset counters.
  update ltv_security.ltv_receipt_budget_policy set bucket=initial_bucket+2 where singleton;
  if ltv_security.reserve_ltv_receipt_budget(c,1) is distinct from false
    or (select used from ltv_security.ltv_receipt_budget_policy where singleton) is distinct from 5
  then raise exception 'TEST FAILED: backwards clock'; end if;
  -- 6. Simulated forward rollover clears old actor rows and charges only new cost.
  update ltv_security.ltv_receipt_budget_policy set bucket=initial_bucket-1 where singleton;
  if ltv_security.reserve_ltv_receipt_budget(c,2) is distinct from true
  then raise exception 'TEST FAILED: rollover reservation'; end if;
  select bucket,used into actual_bucket,total from ltv_security.ltv_receipt_budget_policy where singleton;
  if actual_bucket<initial_bucket or total is distinct from 2
    or (select count(*) from ltv_security.ltv_receipt_budget_actors)<>1
    or (select used from ltv_security.ltv_receipt_budget_actors where actor_digest=c) is distinct from 2
  then raise exception 'TEST FAILED: rollover counters'; end if;
  -- 7. A rolled-back savepoint must not retain an additional charge.
  begin
    if ltv_security.reserve_ltv_receipt_budget(c,1) is distinct from true
    then raise exception 'TEST FAILED: savepoint reservation'; end if;
    raise exception 'intentional fixture rollback' using errcode='P0002';
  exception when sqlstate 'P0002' then null;
  end;
  if (select used from ltv_security.ltv_receipt_budget_policy where singleton) is distinct from 2
    or (select used from ltv_security.ltv_receipt_budget_actors where actor_digest=c) is distinct from 2
  then raise exception 'TEST FAILED: savepoint rollback'; end if;
end;
$$;
rollback;
-- No production data. Multi-session contention and real commit durability
-- are separate acceptance cases, not established by this rollback fixture.
