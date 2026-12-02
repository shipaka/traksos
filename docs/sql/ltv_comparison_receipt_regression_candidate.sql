-- Disposable PG database only, after J/Q/R and receipt S.
-- Synthetic isolated owner fixture; no real financial records or grants.
begin isolation level read committed;
do $$
declare s jsonb:='{"scopeId":"receipt-test","releaseId":"receipt-test-release","methodologyRevision":"v1","currency":"RUB","cohortStart":"2026-10-01","cohortEnd":"2026-11-01","observedThrough":"2026-11-30"}';
declare d text:=repeat('a',64);
declare exp bigint:=floor(extract(epoch from clock_timestamp())*1000)::bigint+3600000;
declare i integer;
declare b text;
begin
  for i in 1..2 loop
    b:='receipt-test-bundle-'||i;
    insert into ltv_security.ltv_comparison_bundles(bundle_id,scope_id,scope,observation_digest,
      review_revision,inventory_revision,review_rows,inventory)
    values(b,'receipt-test',s,d,'r1','i1','[]',
      jsonb_build_object('scope',s,'revision','i1','members','[]'::jsonb,'revenue','[]'::jsonb,'costs','[]'::jsonb));
    insert into ltv_security.ltv_comparison_attestations(bundle_id,scope_id,attestation_ref,review_digest,
      inventory_digest,review_count,member_count,revenue_count,cost_count,valid_until_ms)
    values(b,'receipt-test','receipt-test-attest-'||i,repeat('b',64),repeat('c',64),0,0,0,0,exp);
  end loop;
  -- 1. No matching committed event is inconclusive.
  if ltv_security.read_ltv_comparison_receipt('receipt-test',0,'receipt-test-bundle-1','receipt-test-select-1') is not null
  then raise exception 'TEST FAILED: unrecorded intent'; end if;
  -- 2. Exact selection.
  if ltv_security.select_ltv_comparison('receipt-test',0,'receipt-test-bundle-1','receipt-test-select-1')<>1
  then raise exception 'TEST FAILED: fixture selection'; end if;
  if ltv_security.read_ltv_comparison_receipt('receipt-test',0,'receipt-test-bundle-1','receipt-test-select-1') is distinct from '1'
  then raise exception 'TEST FAILED: exact receipt'; end if;
  -- 3. Scope, generation, bundle and command reference must all match.
  if ltv_security.read_ltv_comparison_receipt('other-scope',0,'receipt-test-bundle-1','receipt-test-select-1') is not null
    or ltv_security.read_ltv_comparison_receipt('receipt-test',1,'receipt-test-bundle-1','receipt-test-select-1') is not null
    or ltv_security.read_ltv_comparison_receipt('receipt-test',0,'receipt-test-bundle-2','receipt-test-select-1') is not null
    or ltv_security.read_ltv_comparison_receipt('receipt-test',0,'receipt-test-bundle-1','receipt-test-other') is not null
    or ltv_security.read_ltv_comparison_receipt('receipt-test',0,null,'receipt-test-select-1') is not null
  then raise exception 'TEST FAILED: receipt mismatch'; end if;
  -- 4. Stop has null bundle, not a selection receipt.
  if ltv_security.stop_ltv_comparison('receipt-test',1,'receipt-test-stop')<>2
  then raise exception 'TEST FAILED: fixture stop'; end if;
  if ltv_security.read_ltv_comparison_receipt('receipt-test',1,null,'receipt-test-stop') is distinct from '2'
    or ltv_security.read_ltv_comparison_receipt('receipt-test',1,'receipt-test-bundle-1','receipt-test-stop') is not null
    or ltv_security.read_ltv_comparison_pin(s,d) is not null
  then raise exception 'TEST FAILED: stop receipt'; end if;
  -- 5. Historical selection remains recorded after stop.
  if ltv_security.read_ltv_comparison_receipt('receipt-test',0,'receipt-test-bundle-1','receipt-test-select-1') is distinct from '1'
  then raise exception 'TEST FAILED: stop erased history'; end if;
  -- 6. A second selection, then revoke; receipt remains but publication is absent.
  if ltv_security.select_ltv_comparison('receipt-test',2,'receipt-test-bundle-2','receipt-test-select-2')<>3
  then raise exception 'TEST FAILED: fixture second selection'; end if;
  insert into ltv_security.ltv_comparison_attestation_revocations(bundle_id,revocation_ref)
    values('receipt-test-bundle-2','receipt-test-revoke');
  if ltv_security.read_ltv_comparison_receipt('receipt-test',2,'receipt-test-bundle-2','receipt-test-select-2') is distinct from '3'
    or ltv_security.read_ltv_comparison_pin(s,d) is not null
  then raise exception 'TEST FAILED: revoked historical receipt'; end if;
  -- 7. Invalid and null arguments cannot confirm.
  if ltv_security.read_ltv_comparison_receipt('receipt-test',-1,null,'receipt-test-stop') is not null
    or ltv_security.read_ltv_comparison_receipt('receipt-test',9223372036854775807,null,'receipt-test-stop') is not null
    or ltv_security.read_ltv_comparison_receipt(null,1,null,'receipt-test-stop') is not null
    or ltv_security.read_ltv_comparison_receipt('receipt-test',1,null,null) is not null
    or ltv_security.read_ltv_comparison_receipt('receipt-test',null,null,'receipt-test-stop') is not null
  then raise exception 'TEST FAILED: invalid arguments'; end if;
end;
$$;
rollback;
-- These fixtures use same-transaction visibility, not proof of durable commit.
-- Independent role and multi-session lost-ack/rollback tests remain mandatory.
