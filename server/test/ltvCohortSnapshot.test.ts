import { test } from "node:test";
import assert from "node:assert/strict";
import type { AcquiredCustomer,LtvEntry } from "../src/domain/customerLifetimeValue.ts";
import { readLtvCohortSnapshot,ltvStreamDigest,type LtvCohortScope,type LtvSnapshotManifest,
  type LtvStreamManifest,type LtvSnapshotSource,type LtvSnapshotApproval } from "../src/services/ltvCohortSnapshot.ts";

const scope:LtvCohortScope={scopeId:"approved-channel-1",cohortStart:"2026-10-01",cohortEnd:"2026-11-01",
  observedThrough:"2026-11-30",currency:"RUB",methodologyRevision:"v1",releaseId:"release-1"};
const members:AcquiredCustomer[]=[{id:"a",acquiredOn:"2026-10-02"},{id:"b",acquiredOn:"2026-10-03"}];
const fee:LtvEntry={id:"fee",customerId:"a",currency:"RUB",recognizedOn:"2026-10-05",kind:"platform_fee",minor:"101"};
const cost:LtvEntry={id:"cost",customerId:"a",currency:"RUB",recognizedOn:"2026-10-05",kind:"attributable_cost",minor:"10"};
function manifest(stream:"membership"|"revenue"|"costs",rows:readonly (AcquiredCustomer|LtvEntry)[],
    coverage:LtvStreamManifest["coverage"]="complete",s=scope):LtvStreamManifest {
  const descriptor={sourceId:"canonical-"+stream,revision:"closed-v1",coverage,count:rows.length};
  return {...descriptor,digest:ltvStreamDigest(s,stream,descriptor,rows)};
}
function fixture():{m:LtvSnapshotManifest; source:LtvSnapshotSource; approval:LtvSnapshotApproval} {
  const m={...scope,membership:manifest("membership",members),revenue:manifest("revenue",[fee]),costs:manifest("costs",[cost])};
  return {m,source:{async members(){return members;},async entries(_s,stream){return stream==="revenue"?[fee]:[cost];}},
    approval:{async current(){return m;}}};
}
test("calculates only after exact independent approval and final recheck",async()=>{
  const f=fixture();let approvals=0;
  const r=await readLtvCohortSnapshot(scope,{async current(s){assert.deepEqual(s,scope);approvals++;return f.m;}},f.source);
  assert.equal(approvals,2);
  assert.equal(r.status,"calculated");
  if(r.status!=="calculated")throw new Error("not calculated");
  assert.deepEqual(r.report.observedLtv,{numeratorMinor:"101",denominator:2});
  assert.equal(r.report.contributionMinor,"91");
  assert.equal(JSON.stringify(r).includes("customerId"),false);
});
test("no independent approval means no source reads",async()=>{
  const f=fixture();
  const r=await readLtvCohortSnapshot(scope,{async current(){return null;}},{
    async members(){throw new Error("unexpected read");},async entries(){throw new Error("unexpected read");},
  });
  assert.deepEqual(r,{status:"unavailable",reason:"approval_missing"});
});
test("reject truncated, reordered, duplicate or altered member streams",async()=>{
  const f=fixture();
  for(const rows of [[members[0]],[...members].reverse(),[members[0],members[0]],
    [members[0],{...members[1],acquiredOn:"2026-10-04"}]]){
    assert.deepEqual(await readLtvCohortSnapshot(scope,f.approval,{...f.source,async members(){return rows;}}),
      {status:"unavailable",reason:"snapshot_mismatch"});
  }
});
test("same row count does not authorize altered commission or cost",async()=>{
  const f=fixture();
  for(const stream of ["revenue","costs"] as const){
    const src:LtvSnapshotSource={...f.source,async entries(_s,k){return k==="revenue"?
      [{...fee,minor:stream==="revenue"?"102":fee.minor}]:[{...cost,minor:stream==="costs"?"11":cost.minor}];}};
    assert.deepEqual(await readLtvCohortSnapshot(scope,f.approval,src),{status:"unavailable",reason:"snapshot_mismatch"});
  }
});
test("partial revenue and unknown costs stay unknown even with matching commitments",async()=>{
  const f=fixture();f.m.revenue=manifest("revenue",[fee],"partial");f.m.costs=manifest("costs",[cost],"unknown");
  const r=await readLtvCohortSnapshot(scope,f.approval,f.source);
  assert.equal(r.status,"calculated");
  if(r.status!=="calculated")throw new Error("not calculated");
  assert.equal(r.report.status,"incomplete");assert.equal(r.report.netRevenueMinor,null);
  assert.equal(r.report.observedLtv,null);assert.equal(r.report.contributionMinor,null);
});
test("membership completeness not inferred from financial records",async()=>{
  const f=fixture();f.m.membership=manifest("membership",members,"unknown");
  const r=await readLtvCohortSnapshot(scope,f.approval,f.source);
  if(r.status!=="calculated")throw new Error("not calculated");
  assert.equal(r.report.customers,null);assert.equal(r.report.netRevenueMinor,null);
});
test("scope substitution or altered source revision fails even with equal content",async()=>{
  const f=fixture();
  assert.deepEqual(await readLtvCohortSnapshot({...scope,scopeId:"other"},f.approval,f.source),
    {status:"unavailable",reason:"snapshot_mismatch"});
  f.m.revenue={...f.m.revenue,revision:"new"};
  assert.deepEqual(await readLtvCohortSnapshot(scope,f.approval,f.source),
    {status:"unavailable",reason:"snapshot_mismatch"});
});
test("withdrawn or changed approval suppresses computed result",async()=>{
  const f=fixture();
  for(const final of [null,{...f.m,costs:{...f.m.costs,revision:"changed"}}]){
    let n=0;
    assert.deepEqual(await readLtvCohortSnapshot(scope,{async current(){return ++n===1?f.m:final;}},f.source),
      {status:"unavailable",reason:"approval_changed"});
  }
});
test("reject cross-stream event types and internally inconsistent approved content",async()=>{
  const f=fixture();
  assert.throws(()=>manifest("revenue",[cost]),/invalid financial row/);
  const alien={...fee,customerId:"alien"};f.m.revenue=manifest("revenue",[alien]);
  assert.deepEqual(await readLtvCohortSnapshot(scope,f.approval,{...f.source,async entries(_s,k){return k==="revenue"?[alien]:[cost];}}),
    {status:"unavailable",reason:"snapshot_mismatch"});
});
test("source failure cannot yield empty or partial fabricated report",async()=>{
  const f=fixture();
  assert.deepEqual(await readLtvCohortSnapshot(scope,f.approval,{...f.source,async entries(){throw new Error("unavailable");}}),
    {status:"unavailable",reason:"snapshot_mismatch"});
});
