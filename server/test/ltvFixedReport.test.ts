import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateObservedLtv, type AcquiredCustomer,type LtvEntry } from "../src/domain/customerLifetimeValue.ts";
import { ltvStreamDigest,type LtvCohortScope,type LtvSnapshotManifest,type LtvStreamManifest } from "../src/services/ltvCohortSnapshot.ts";
import { readLtvFixedReport,ltvManifestCommitment,ltvOutputCommitment,projectLtvFixedReport,
  type LtvFixedPlan,type LtvFixedProvider,type LtvReadAuthority } from "../src/services/ltvFixedReport.ts";
import { registerLtvFixedReport } from "../src/http/ltvFixedReportRoutes.ts";
import { Router,type Ctx } from "../src/http/router.ts";
import { registerLtvCapabilityRoute } from "../src/http/ltvCapabilityRoutes.ts";

const time=Date.parse("2026-12-01T10:00:00Z");
const authority:LtvReadAuthority={actorId:"owner",sessionId:"session",authorityEpoch:"epoch1",scopeId:"scope",
  permission:"financial_analytics_ltv"};
const scope:LtvCohortScope={scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
  cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"};
function fixture(count=10, costCoverage:LtvStreamManifest["coverage"]="complete") {
  const members:AcquiredCustomer[]=Array.from({length:count},(_,i)=>({id:"u"+String(i).padStart(3,"0"),acquiredOn:"2026-10-02"}));
  const revenue:LtvEntry[]=members.map(m=>({id:"fee:"+m.id,customerId:m.id,currency:"RUB",kind:"platform_fee",
    recognizedOn:"2026-10-05",minor:"101"}));
  const costs:LtvEntry[]=[];
  function manifest(k:"membership"|"revenue"|"costs",rows:readonly(AcquiredCustomer|LtvEntry)[],
    coverage:LtvStreamManifest["coverage"]="complete"):LtvStreamManifest {
    const d={sourceId:k,revision:"r1",count:rows.length,coverage};
    return {...d,digest:ltvStreamDigest(scope,k,d,rows)};
  }
  const m:LtvSnapshotManifest={...scope,membership:manifest("membership",members),
    revenue:manifest("revenue",revenue),costs:manifest("costs",costs,costCoverage)};
  const plan:LtvFixedPlan={scope,manifestDigest:ltvManifestCommitment(m),minimumCustomers:5,
    disclosurePolicyRevision:"policy1",validUntilMs:time+60000,approvedOutputDigest:"0".repeat(64)};
  const internal=calculateObservedLtv({...scope,members,entries:revenue,membershipCoverage:"complete",
    revenueCoverage:"complete",costCoverage});
  const report=projectLtvFixedReport(plan,internal);
  if(report)plan.approvedOutputDigest=ltvOutputCommitment(plan,report);
  const calls:string[]=[];
  const provider:LtvFixedProvider={
    source:{async members(){calls.push("members");return members;},async entries(_s,k){calls.push(k);return k==="revenue"?revenue:costs;}},
    approval:{async current(){calls.push("manifest");return m;}},
    async selected(){calls.push("selection");return plan;},
    async reserveRead(){calls.push("budget");return true;},
    async authorizeDisclosure(input){calls.push("disclosure");return input.outputDigest===plan.approvedOutputDigest;},
  };
  return {provider,plan,m,calls};
}
const auth=async()=>authority;
const now=()=>time;
test("only fixed approved cohort metrics, no underlying identifiers",async()=>{
  const f=fixture();
  const r=await readLtvFixedReport(f.provider,auth,now);
  assert.equal(r.status,"ok");
  if(r.status!=="ok")throw new Error("not ok");
  assert.deepEqual(r.report.observedLtv,{numeratorMinor:"1010",denominator:10});
  assert.equal(r.report.contributionMinor,"1010");
  assert.equal(JSON.stringify(r).includes("u000"),false);
  assert.equal(f.calls[0],"budget");assert.equal(f.calls.filter(x=>x==="manifest").length,3);
  assert.equal(f.calls.filter(x=>x==="selection").length,2);
});
test("no authority or exhausted shared budget performs no source reads",async()=>{
  const f=fixture();
  assert.deepEqual(await readLtvFixedReport(f.provider,async()=>null,now),{status:"denied"});
  assert.deepEqual(f.calls,[]);
  f.provider.reserveRead=async()=>false;
  assert.deepEqual(await readLtvFixedReport(f.provider,auth,now),{status:"limited"});
  assert.deepEqual(f.calls,[]);
});
test("small cohorts and unapproved output are suppressed",async()=>{
  const small=fixture(4);
  assert.deepEqual(await readLtvFixedReport(small.provider,auth,now),{status:"unavailable"});
  assert.equal(small.calls.includes("disclosure"),false);
  const f=fixture();f.plan.approvedOutputDigest="1".repeat(64);
  assert.deepEqual(await readLtvFixedReport(f.provider,auth,now),{status:"unavailable"});
  assert.equal(f.calls.includes("disclosure"),false);
});
test("unknown costs stay unknown, never presented as zero",async()=>{
  const f=fixture(10,"unknown");
  const r=await readLtvFixedReport(f.provider,auth,now);
  if(r.status!=="ok")throw new Error("not ok");
  assert.equal(r.report.attributableCostsMinor,null);assert.equal(r.report.contributionMinor,null);
});
test("different source manifest cannot substitute for selected release",async()=>{
  const f=fixture();f.m.revenue={...f.m.revenue,revision:"different"};
  assert.deepEqual(await readLtvFixedReport(f.provider,auth,now),{status:"unavailable"});
  assert.equal(f.calls.includes("members"),false);
});
test("independent disclosure denial suppresses even an approved large cohort",async()=>{
  const f=fixture();f.provider.authorizeDisclosure=async()=>false;
  assert.deepEqual(await readLtvFixedReport(f.provider,auth,now),{status:"unavailable"});
});
test("scope and session changes prevent result even after calculation",async()=>{
  for(const field of ["scopeId","sessionId","authorityEpoch"] as const){
    const f=fixture();let changed=false;
    f.provider.authorizeDisclosure=async()=>{changed=true;return true;};
    assert.deepEqual(await readLtvFixedReport(f.provider,async()=>changed?{...authority,[field]:"changed"}:authority,now),
      {status:"denied"});
  }
});
test("final selection or manifest withdrawal suppresses result",async()=>{
  for(const which of ["selection","manifest"]){
    const f=fixture();let withdrawn=false;
    f.provider.authorizeDisclosure=async()=>{withdrawn=true;return true;};
    if(which==="selection")f.provider.selected=async()=>withdrawn?null:f.plan;
    else f.provider.approval.current=async()=>withdrawn?null:f.m;
    assert.deepEqual(await readLtvFixedReport(f.provider,auth,now),{status:"unavailable"});
  }
});
test("unclosed MSK day, elapsed expiry and clock rollback are rejected",async()=>{
  const f=fixture();
  assert.deepEqual(await readLtvFixedReport(f.provider,auth,()=>Date.parse("2026-11-30T20:59:59Z")),
    {status:"unavailable"});
  for(const end of [time+60000,time-1]){
    let n=0;
    assert.deepEqual(await readLtvFixedReport(fixture().provider,auth,()=>++n===1?time:end),{status:"unavailable"});
  }
});
test("route default off, rejects filters, and binds live authority to authenticated actor",async()=>{
  const r=new Router();const path="/api/admin/analytics/observed-ltv";
  registerLtvFixedReport(r);assert.equal(r.match("POST",path),null);
  const f=fixture();
  registerLtvFixedReport(r,{provider:f.provider,authorize:async()=>({...authority,actorId:"other"}),now});
  assert.equal(r.match("GET",path),null);
  const route=r.match("POST",path);assert.ok(route);
  const c={user:{id:"owner",roles:["admin"]},query:new URLSearchParams(),rawBody:"",
    body:{scopeKey:"a".repeat(64),generation:"b".repeat(64)},
    headers:{authorization:"Bearer opaque-token"}} as unknown as Ctx;
  await assert.rejects(async()=>route.route.handler({...c,query:new URLSearchParams("scope=other")}),/Отчёт не принимает параметры/);
  await assert.rejects(async()=>route.route.handler(c),/Нет доступа/);
  assert.deepEqual(f.calls,[]);
});

test("discovery is default off and returns metadata only after the same disclosure gate",async()=>{
  const r=new Router(),path="/api/admin/analytics/observed-ltv/capability";
  registerLtvCapabilityRoute(r);assert.equal(r.match("GET",path),null);
  const f=fixture();
  registerLtvCapabilityRoute(r,{provider:f.provider,authorize:async()=>authority,now});
  const route=r.match("GET",path);assert.ok(route);
  const c={user:{id:"owner",roles:["admin"]},query:new URLSearchParams(),rawBody:"",
    headers:{authorization:"Bearer opaque-token"}} as unknown as Ctx;
  const result=await route.route.handler(c) as Record<string,unknown>;
  assert.deepEqual(Object.keys(result).sort(),["status","scopeKey","generation","releaseId","cohortStart","cohortEnd",
    "observedThrough","validUntilMs"].sort());
  assert.equal(result.status,"available");assert.equal(result.releaseId,"release");
  assert.equal(result.validUntilMs,time+60000);
  assert.equal(f.calls[0],"budget");assert.equal(f.calls.includes("disclosure"),true);
  assert.match(String(result.scopeKey),/^[0-9a-f]{64}$/);
  assert.match(String(result.generation),/^[0-9a-f]{64}$/);
  f.provider.authorizeDisclosure=async()=>false;
  assert.deepEqual(await route.route.handler(c),{status:"unavailable"});
  await assert.rejects(async()=>route.route.handler({...c,query:new URLSearchParams("scope=other")}),/Отчёт не принимает параметры/);
});
test("presentation generation binds session, irreversible epoch and fixed release",async()=>{
  const f=fixture();
  const first=await readLtvFixedReport(f.provider,auth,now);
  const second=await readLtvFixedReport(f.provider,async()=>({...authority,authorityEpoch:"new"}),now);
  const third=await readLtvFixedReport(f.provider,async()=>({...authority,sessionId:"new"}),now);
  if(first.status!=="ok"||second.status!=="ok"||third.status!=="ok")throw new Error("not ok");
  assert.notEqual(first.presentation.generation,second.presentation.generation);
  assert.notEqual(first.presentation.generation,third.presentation.generation);
  assert.notEqual(first.presentation.scopeKey,third.presentation.scopeKey);
});

test("expected binding rejects changed epoch/session before reading financial rows",async()=>{
  const f=fixture();const first=await readLtvFixedReport(f.provider,auth,now);
  if(first.status!=="ok")throw new Error("not ok");
  const expected={scopeKey:first.presentation.scopeKey,generation:first.presentation.generation};
  for(const changed of [{...authority,authorityEpoch:"new"},{...authority,sessionId:"new"}]){
    f.calls.length=0;
    assert.deepEqual(await readLtvFixedReport(f.provider,async()=>changed,now,expected),{status:"unavailable"});
    assert.equal(f.calls.includes("members"),false);
    assert.equal(f.calls.includes("disclosure"),false);
  }
  const next=await readLtvFixedReport(f.provider,auth,now,expected);
  assert.equal(next.status,"ok");
});
test("same release id with a changed selected plan cannot reuse old binding",async()=>{
  const f=fixture(),first=await readLtvFixedReport(f.provider,auth,now);
  if(first.status!=="ok")throw new Error("not ok");
  f.plan.validUntilMs+=1000;f.calls.length=0;
  assert.deepEqual(await readLtvFixedReport(f.provider,auth,now,first.presentation),{status:"unavailable"});
  assert.equal(f.calls.includes("members"),false);
});
test("POST requires exact binding, returns verified scope/generation and no unbound GET",async()=>{
  const f=fixture(),first=await readLtvFixedReport(f.provider,auth,now);
  if(first.status!=="ok")throw new Error("not ok");
  const expected={scopeKey:first.presentation.scopeKey,generation:first.presentation.generation};
  const r=new Router(),path="/api/admin/analytics/observed-ltv";
  registerLtvFixedReport(r,{provider:f.provider,authorize:auth,now});
  assert.equal(r.match("GET",path),null);
  const route=r.match("POST",path);assert.ok(route);
  const c={user:{id:"owner",roles:["admin"]},query:new URLSearchParams(),rawBody:"",
    headers:{authorization:"Bearer opaque-token"},body:expected} as unknown as Ctx;
  f.calls.length=0;
  for(const body of [null,{},expected.scopeKey,{...expected,releaseId:"other"},
    {...expected,generation:"wrong"},{...expected,scopeKey:123}]){
    await assert.rejects(async()=>route.route.handler({...c,body}),/Сначала проверьте доступ/);
  }
  assert.deepEqual(f.calls,[]);
  assert.deepEqual(await route.route.handler(c),{...first.report,...expected});
  assert.deepEqual(await route.route.handler({...c,body:{...expected,generation:"0".repeat(64)}}),{status:"unavailable"});
});
