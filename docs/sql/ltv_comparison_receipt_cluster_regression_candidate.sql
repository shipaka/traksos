-- Disposable isolated PostgreSQL only. Run after cluster guard W as test owner.
-- psql -X -v ON_ERROR_STOP=1 -f this-file.sql
-- Fresh session only; no session-level advisory locks.
begin isolation level read committed;
do $$
declare a text:=repeat('a',64);
declare b text:=repeat('b',64);
declare slot integer;
begin
  if pg_is_in_recovery() or exists(select 1 from ltv_security.ltv_receipt_cluster_policy)
    or exists(select 1 from pg_locks where pid=pg_backend_pid() and locktype='advisory')
  then raise exception 'FIXTURE REFUSED: expected empty disposable primary and fresh session'; end if;
  -- 1. No policy or locks cannot confirm ownership.
  if ltv_security.acquire_ltv_receipt_slot(a) is not null
    or ltv_security.holds_ltv_receipt_slot(a,1) is distinct from false
  then raise exception 'TEST FAILED: missing policy'; end if;
  insert into ltv_security.ltv_receipt_cluster_policy(singleton,enabled,slot_count)
    values(true,false,1);
  -- 2. Disabled policy and malformed actor cannot acquire a slot.
  if ltv_security.acquire_ltv_receipt_slot(a) is not null
  then raise exception 'TEST FAILED: disabled policy'; end if;
  update ltv_security.ltv_receipt_cluster_policy set enabled=true;
  if ltv_security.acquire_ltv_receipt_slot('bad') is not null
    or ltv_security.acquire_ltv_receipt_slot(null) is not null
  then raise exception 'TEST FAILED: malformed actor'; end if;
  -- 3. Acquiring one slot in a subtransaction establishes exact ownership.
  begin
    slot:=ltv_security.acquire_ltv_receipt_slot(a);
    if slot is distinct from 1
      or ltv_security.holds_ltv_receipt_slot(a,slot) is distinct from true
    then raise exception 'TEST FAILED: exact slot'; end if;
    -- Actor hashes can collide. Refuse ambiguous synthetic fixture rather than
    -- assert different identity from an intentionally truncated hash.
    if hashtext(a)=hashtext(b) then raise exception 'FIXTURE REFUSED: actor hash collision'; end if;
    -- 4. Wrong actor, slot and null inputs are not held.
    if ltv_security.holds_ltv_receipt_slot(b,slot) is distinct from false
      or ltv_security.holds_ltv_receipt_slot(a,2) is distinct from false
      or ltv_security.holds_ltv_receipt_slot(null,slot) is distinct from false
      or ltv_security.holds_ltv_receipt_slot(a,null) is distinct from false
    then raise exception 'TEST FAILED: false ownership'; end if;
    raise exception 'intentional fixture rollback' using errcode='P0002';
  exception when sqlstate 'P0002' then null;
  end;
  -- 5. Subtransaction rollback releases both transaction-level locks.
  if ltv_security.holds_ltv_receipt_slot(a,1) is distinct from false
    or exists(select 1 from pg_locks where pid=pg_backend_pid() and locktype='advisory')
  then raise exception 'TEST FAILED: rollback released neither lock'; end if;
  -- 6. A different actor can acquire the released slot.
  slot:=ltv_security.acquire_ltv_receipt_slot(b);
  if slot is distinct from 1 or ltv_security.holds_ltv_receipt_slot(b,slot) is distinct from true
  then raise exception 'TEST FAILED: slot reuse after rollback'; end if;
end;
$$;
rollback;
-- 7. After top-level rollback the session must retain no advisory locks.
do $$
begin
  if exists(select 1 from pg_locks where pid=pg_backend_pid() and locktype='advisory')
  then raise exception 'TEST FAILED: top-level lock release'; end if;
end;
$$;
-- Reentrancy within one PostgreSQL backend is NOT a concurrency test.
-- Use independent sessions for actor exclusion, global capacity and policy
-- lock contention; see LTV_COMPARISON_RECEIPT_ACCEPTANCE.md.
