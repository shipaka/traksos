-- Synthetic SQL regression; disposable database only, after J/Q/R.
-- Run as isolated test owner. No production data. Entire script rolls back.
begin isolation level read committed;
do $$
declare s jsonb:='{"scopeId":"r-test","releaseId":"r-test-release","methodologyRevision":"v1","currency":"RUB","cohortStart":"2026-10-01","cohortEnd":"2026-11-01","observedThrough":"2026-11-30"}';
declare d text:=repeat('a',64);
declare exp bigint:=floor(extract(epoch from clock_timestamp())*1000)::bigint+3600000;
declare i integer;
declare b text;
begin
  for i in 1..5 loop
    b:='r-test-bundle-'||i;
    insert into ltv_security.ltv_comparison_bundles(bundle_id,scope_id,scope,observation_digest,
      review_revision,inventory_revision,review_rows,inventory)
    values(b,'r-test',s,d,'r1','i1','[]',
      jsonb_build_object('scope',s,'revision','i1','members','[]'::jsonb,'revenue','[]'::jsonb,'costs','[]'::jsonb));
    if i<>1 then
      insert into ltv_security.ltv_comparison_attestations(bundle_id,scope_id,attestation_ref,review_digest,
        inventory_digest,review_count,member_count,revenue_count,cost_count,valid_until_ms)
      values(b,'r-test','attest-'||i,repeat('b',64),repeat('c',64),0,
        case when i=5 then 1 else 0 end,0,0,exp);
    end if;
  end loop;
  -- 1. No attestation: cannot select.
  begin
    perform ltv_security.select_ltv_comparison('r-test',0,'r-test-bundle-1','s1');
    raise exception 'TEST FAILED: unreviewed selection' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'comparison bundle not selectable' then raise; end if;
  end;
  -- 2. Attestation counts must match the frozen package.
  begin
    perform ltv_security.select_ltv_comparison('r-test',0,'r-test-bundle-5','s5');
    raise exception 'TEST FAILED: count mismatch' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'comparison bundle not selectable' then raise; end if;
  end;
  -- 3. Exact approved selection, current reader returns generation 1.
  if ltv_security.select_ltv_comparison('r-test',0,'r-test-bundle-2','s2')<>1
    or (ltv_security.read_ltv_comparison_pin(s,d)->>'generation') is distinct from '1'
  then raise exception 'TEST FAILED: selection'; end if;
  -- 4. Stale selector cannot overwrite generation 1.
  begin
    perform ltv_security.select_ltv_comparison('r-test',0,'r-test-bundle-3','s3-old');
    raise exception 'TEST FAILED: stale selector' using errcode='P0002';
  exception when serialization_failure then null;
  end;
  -- 5. Stop is latest and never falls back to prior package.
  if ltv_security.stop_ltv_comparison('r-test',1,'stop1')<>2
    or ltv_security.read_ltv_comparison_pin(s,d) is not null
  then raise exception 'TEST FAILED: stop fallback'; end if;
  -- 6. Previously selected package cannot be selected again.
  begin
    perform ltv_security.select_ltv_comparison('r-test',2,'r-test-bundle-2','s2-again');
    raise exception 'TEST FAILED: reselection' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'comparison bundle not selectable' then raise; end if;
  end;
  -- 7. A new approved package may be selected; revocation blocks it.
  if ltv_security.select_ltv_comparison('r-test',2,'r-test-bundle-3','s3')<>3
  then raise exception 'TEST FAILED: next generation'; end if;
  insert into ltv_security.ltv_comparison_attestation_revocations(bundle_id,revocation_ref)
    values('r-test-bundle-3','rev3');
  if ltv_security.read_ltv_comparison_pin(s,d) is not null
    or ltv_security.read_ltv_comparison_reviews(s,d,'r1',1) is not null
    or ltv_security.read_ltv_comparison_inventory(s,d,'i1',1,1,1) is not null
  then raise exception 'TEST FAILED: revoked read'; end if;
  -- 8. Revocation of an unused attestation prevents its first selection.
  insert into ltv_security.ltv_comparison_attestation_revocations(bundle_id,revocation_ref)
    values('r-test-bundle-4','rev4');
  begin
    perform ltv_security.select_ltv_comparison('r-test',3,'r-test-bundle-4','s4');
    raise exception 'TEST FAILED: revoked unused bundle' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'comparison bundle not selectable' then raise; end if;
  end;
  -- 9. Attestations are append-only.
  begin
    update ltv_security.ltv_comparison_attestations set review_digest=repeat('d',64)
      where bundle_id='r-test-bundle-2';
    raise exception 'TEST FAILED: rewrite' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'LTV release history is immutable' then raise; end if;
  end;
end;
$$;
rollback;
-- Still required: separate-role tests, parallel sessions with stale expected
-- generation, expiry/clock/failover, connection transaction policy, restore.
