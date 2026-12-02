import {test} from "node:test";
import assert from "node:assert/strict";
import {prepareLtvRelease,type LtvPreparationInput} from "../src/services/ltvReleasePreparation.ts";
import {ltvManifestCommitment,ltvOutputCommitment} from "../src/services/ltvFixedReport.ts";
import {readLtvCohortSnapshot} from "../src/services/ltvCohortSnapshot.ts";
import type {LtvEntry} from "../src/domain/customerLifetimeValue.ts";

const now=Date.parse("2026-12-01T10:00:00Z");
export function releaseFixture():LtvPreparationInput{
  const members=Array.from({length:5},(_,i)=>({id:"c"+i,acquiredOn:"2026-10-02"}));
  const fee:LtvEntry={id:"fee",customerId:"c0",kind:"platform_fee",currency:"RUB",minor:"1001",recognizedOn:"2026-10-03"};
  const refund:LtvEntry={...fee,id:"refund",kind:"fee_refund",minor:"101",originalFeeId:"fee",recognizedOn:"2026-10-04"};
  const cost:LtvEntry={...fee,id:"cost",kind:"attributable_cost",minor:"200"};
  return {scope:{scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"},
    members,revenue:[refund,fee],costs:[cost],minimumCustomers:5,
    disclosurePolicyRevision:"policy",validUntilMs:now+60000,
    descriptors:{membership:{sourceId:"members",revision:"r1",coverage:"complete"},
      revenue:{sourceId:"recognized",revision:"r1",coverage:"complete"},
      costs:{sourceId:"costs",revision:"r1",coverage:"complete"}}};
}
test("draft exact fee/refund and contribution, includes all inactive customers",()=>{
  const input=releaseFixture(),r=prepareLtvRelease(input,now);
  assert.equal(r.status,"review_required");
  assert.ok(r.proposedPlan&&r.proposedReport);
  assert.deepEqual(r.proposedReport.observedLtv,{numeratorMinor:"900",denominator:5});
  assert.equal(r.proposedReport.contributionMinor,"700");
  assert.equal(r.manifestDigest,ltvManifestCommitment(r.manifest));
  assert.equal(r.proposedPlan.approvedOutputDigest,ltvOutputCommitment(r.proposedPlan,r.proposedReport));
  assert.equal(input.revenue[0].id,"refund");
  assert.equal(r.payload.revenue[0].id,"fee");
});
test("canonical sort yields identical commitments independent of input order",()=>{
  const input=releaseFixture(),a=prepareLtvRelease(input,now);
  const b=prepareLtvRelease({...input,members:[...input.members].reverse(),revenue:[...input.revenue].reverse()},now);
  assert.deepEqual(a,b);
});
test("prepared payload matches existing C exact validation",async()=>{
  const r=prepareLtvRelease(releaseFixture(),now);
  const result=await readLtvCohortSnapshot(r.scope,{async current(){return r.manifest;}},{
    async members(){return r.payload.members;},
    async entries(_scope,kind){return r.payload[kind];},
  });
  assert.equal(result.status,"calculated");
  if(result.status!=="calculated")throw new Error("not calculated");
  assert.equal(result.report.netRevenueMinor,"900");
});
test("partial membership or revenue, small cohorts do not produce disclosure plans",()=>{
  const a=releaseFixture();
  for(const kind of ["membership","revenue"] as const){
    const r=prepareLtvRelease({...a,descriptors:{...a.descriptors,[kind]:{...a.descriptors[kind],coverage:"partial"}}},now);
    assert.equal(r.status,"not_publishable");assert.equal(r.proposedPlan,null);assert.equal(r.proposedReport,null);
  }
  assert.equal(prepareLtvRelease({...a,minimumCustomers:6},now).proposedPlan,null);
});
test("unknown cost remains unknown even in otherwise reviewable report",()=>{
  const a=releaseFixture();
  const r=prepareLtvRelease({...a,descriptors:{...a.descriptors,costs:{...a.descriptors.costs,coverage:"unknown"}}},now);
  assert.equal(r.status,"review_required");
  assert.equal(r.proposedReport?.contributionMinor,null);
  assert.equal(r.proposedReport?.attributableCostsMinor,null);
});
test("reject duplicate members, duplicate entries and unmatched refunds",()=>{
  const a=releaseFixture();
  assert.throws(()=>prepareLtvRelease({...a,members:[...a.members,a.members[0]]},now));
  assert.throws(()=>prepareLtvRelease({...a,revenue:[...a.revenue,a.revenue[0]]},now));
  assert.throws(()=>prepareLtvRelease({...a,revenue:[a.revenue[0]]},now));
});
test("reject open Moscow day, expired plan, non-RUB and oversized draft",()=>{
  const a=releaseFixture();
  assert.throws(()=>prepareLtvRelease({...a,scope:{...a.scope,observedThrough:"2026-12-01"}},now));
  assert.throws(()=>prepareLtvRelease({...a,scope:{...a.scope,currency:"USD"}},now));
  assert.throws(()=>prepareLtvRelease({...a,validUntilMs:now},now));
  assert.throws(()=>prepareLtvRelease({...a,members:Array(5001).fill(a.members[0])},now));
  assert.throws(()=>prepareLtvRelease({...a,revenue:Array(20001).fill(a.revenue[0])},now));
});
