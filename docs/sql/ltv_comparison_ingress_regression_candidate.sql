-- Disposable test database only, J/Q/R/S installed, test owner.
begin isolation level read committed;
do $$
declare s jsonb:='{"scopeId":"s-ingress","releaseId":"r","methodologyRevision":"v1","currency":"RUB","cohortStart":"2026-10-01","cohortEnd":"2026-11-01","observedThrough":"2026-11-30"}';
declare d text:=repeat('a',64);
declare rd text:=repeat('b',64);
declare idg text:=repeat('c',64);
declare exp bigint:=floor(extract(epoch from clock_timestamp())*1000)::bigint+3600000;
declare i jsonb:=jsonb_build_object('scope',s,'revision','i1','members','[]'::jsonb,'revenue','[]'::jsonb,'costs','[]'::jsonb);
declare a ltv_security.ltv_comparison_attestations%rowtype;
begin
  -- Wrong scope cannot publish.
  begin
    perform ltv_security.publish_ltv_comparison_bundle('wrong','s-bad',s,d,'r1','i1','[]',i);
    raise exception 'TEST FAILED: wrong scope' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'invalid comparison package' then raise; end if;
  end;
  perform ltv_security.publish_ltv_comparison_bundle('s-ingress','s-good',s,d,'r1','i1','[]',i);
  -- Duplicate cannot replace the original.
  begin
    perform ltv_security.publish_ltv_comparison_bundle('s-ingress','s-good',s,d,'r2','i1','[]',i);
    raise exception 'TEST FAILED: duplicate publication' using errcode='P0002';
  exception when unique_violation then null;
  end;
  -- Cross-scope reviewer denied.
  begin
    perform ltv_security.attest_ltv_comparison_bundle('wrong','s-good','s-att-wrong',rd,idg,exp);
    raise exception 'TEST FAILED: cross scope review' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'comparison package unavailable' then raise; end if;
  end;
  -- Expired approval denied.
  begin
    perform ltv_security.attest_ltv_comparison_bundle('s-ingress','s-good','s-expired',rd,idg,1);
    raise exception 'TEST FAILED: expired approval' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'invalid comparison expiry' then raise; end if;
  end;
  perform ltv_security.attest_ltv_comparison_bundle('s-ingress','s-good','s-att',rd,idg,exp);
  select * into a from ltv_security.ltv_comparison_attestations where bundle_id='s-good';
  if not found or a.review_count<>0 or a.member_count<>0 or a.revenue_count<>0 or a.cost_count<>0
    or a.reviewed_at>clock_timestamp() or a.valid_until_ms<>exp
  then raise exception 'TEST FAILED: derived counts or clock'; end if;
  -- No second approval for the same package.
  begin
    perform ltv_security.attest_ltv_comparison_bundle('s-ingress','s-good','s-att-second',rd,idg,exp);
    raise exception 'TEST FAILED: duplicate approval' using errcode='P0002';
  exception when unique_violation then null;
  end;
  if ltv_security.select_ltv_comparison('s-ingress',0,'s-good','s-sel')<>1
  then raise exception 'TEST FAILED: selection'; end if;
  if (ltv_security.read_ltv_comparison_pin(s,d)->>'generation') is distinct from '1'
  then raise exception 'TEST FAILED: visible approval'; end if;
  -- Wrong-scope revoke cannot affect current package.
  begin
    perform ltv_security.revoke_ltv_comparison_bundle('wrong','s-good','s-rev-wrong');
    raise exception 'TEST FAILED: cross scope revocation' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'comparison attestation unavailable' then raise; end if;
  end;
  if ltv_security.revoke_ltv_comparison_bundle('s-ingress','s-good','s-rev') is distinct from true
  then raise exception 'TEST FAILED: revoke'; end if;
  if ltv_security.revoke_ltv_comparison_bundle('s-ingress','s-good','s-rev') is distinct from false
  then raise exception 'TEST FAILED: exact revoke retry'; end if;
  if ltv_security.read_ltv_comparison_pin(s,d) is not null
  then raise exception 'TEST FAILED: revoked read'; end if;
  begin
    perform ltv_security.revoke_ltv_comparison_bundle('s-ingress','s-good','s-rev-other');
    raise exception 'TEST FAILED: conflicting retry' using errcode='P0002';
  exception when raise_exception then
    if sqlerrm<>'comparison already revoked' then raise; end if;
  end;
end;
$$;
rollback;
-- Additional required checks: actual role ACL, parallel select/revoke
-- transactions, failover/restore, lock timeout and in-flight read behavior.
