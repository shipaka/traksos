-- Disposable isolated PostgreSQL only. Run after primary identity Y as
-- test owner with reviewed pg_control_system permission. No real identity
-- is printed or stored. This self-reference fixture is NOT infrastructure
-- attestation and must never be used to configure production workers.
begin read only;
do $$
declare s text;
declare d text;
declare t text;
declare wrong_s text;
declare wrong_d text;
declare wrong_t text;
begin
  if pg_is_in_recovery() then raise exception 'FIXTURE REFUSED: expected primary'; end if;
  select system_identifier::text into strict s from pg_control_system();
  select oid::text into strict d from pg_database where datname=current_database();
  t:=(extract(epoch from pg_postmaster_start_time())*1000000)::bigint::text;
  -- 1. Exact identity returns true.
  if ltv_security.matches_ltv_receipt_primary(s,d,t) is distinct from true
  then raise exception 'TEST FAILED: exact primary identity'; end if;
  -- 2. Change each field independently, without numeric overflow.
  wrong_s:=case when s='1' then '2' else '1' end;
  wrong_d:=case when d='1' then '2' else '1' end;
  wrong_t:=case when t='1' then '2' else '1' end;
  if ltv_security.matches_ltv_receipt_primary(wrong_s,d,t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary(s,wrong_d,t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary(s,d,wrong_t) is distinct from false
  then raise exception 'TEST FAILED: mismatched primary identity'; end if;
  -- 3. Null arguments fail closed.
  if ltv_security.matches_ltv_receipt_primary(null,d,t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary(s,null,t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary(s,d,null) is distinct from false
  then raise exception 'TEST FAILED: null primary identity'; end if;
  -- 4. Noncanonical and out-of-range decimal strings do not match.
  if ltv_security.matches_ltv_receipt_primary('0',d,t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary(s,'0'||d,t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary(s,d,'0'||t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary('9223372036854775808',d,t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary(s,'4294967296',t) is distinct from false
    or ltv_security.matches_ltv_receipt_primary(s,d,'1e15') is distinct from false
  then raise exception 'TEST FAILED: noncanonical primary identity'; end if;
  -- 5. Recheck within the same transaction, exact values still required.
  if ltv_security.matches_ltv_receipt_primary(s,d,t) is distinct from true
  then raise exception 'TEST FAILED: identity recheck'; end if;
end;
$$;
rollback;
-- Actual primary restart, replica and mismatched-cluster behavior requires
-- separately provisioned infrastructure and independently pinned identity.
