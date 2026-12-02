import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db} from "../src/db/index.ts";
import type {LtvEntry} from "../src/domain/customerLifetimeValue.ts";
import {prepareLtvRelease} from "../src/services/ltvReleasePreparation.ts";
import {LtvPublishedReleaseStore} from "../src/services/ltvPublishedReleaseStore.ts";
import {readLtvFixedReport,type LtvReadAuthority} from "../src/services/ltvFixedReport.ts";

const time=Date.parse("2026-12-01T10:00:00Z");
const actorId="00000000-0000-0000-0000-000000000001";
const authority:LtvReadAuthority={actorId,scopeId:"scope",sessionId:"session",authorityEpoch:"grant:1",
  permission:"financial_analytics_ltv"};
function fixture(){
  const scope={scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"};
  const members=Array.from({length:5},(_,i)=>({id:"c"+i,acquiredOn:"2026-10-02"}));
  const revenue:LtvEntry[]=members.map(m=>({id:"fee:"+m.id,customerId:m.id,kind:"platform_fee",
    minor:"100",currency:"RUB",recognizedOn:"2026-10-03"}));
  const draft=prepareLtvRelease({scope,members,revenue,costs:[],minimumCustomers:5,
    disclosurePolicyRevision:"policy",validUntilMs:time+60000,
    descriptors:{membership:{sourceId:"m",revision:"r1",coverage:"complete"},
      revenue:{sourceId:"r",revision:"r1",coverage:"complete"},
      costs:{sourceId:"c",revision:"r1",coverage:"unknown"}}},time);
  const plan=draft.proposedPlan!;
  let selected:Record<string,unknown>|null={...scope,manifest:draft.manifest,manifestDigest:draft.manifestDigest,
    minimumCustomers:plan.minimumCustomers,policyRevision:plan.disclosurePolicyRevision,
    approvedOutputDigest:plan.approvedOutputDigest,validUntilMs:String(plan.validUntilMs)};
  let payload:Record<string,unknown>={...draft.payload};
  let budget=true,reads=0,withdrawAfter:number|null=null;
  const calls:{sql:string;params?:unknown[]}[]=[];
  const reserved:string[]=[];
  const db={driver:"pg",async one(sql:string,params?:unknown[]){
    calls.push({sql,params});
    if(sql.includes("join ltv_security.ltv_frozen_payloads")){
      reads++;
      if(!selected)return null;
      assert.deepEqual(params,["scope","release",draft.manifestDigest]);
      const field=sql.includes("select p.members")?"members":sql.includes("select p.revenue")?"revenue":"costs";
      const result={rows:structuredClone(payload[field])};
      if(withdrawAfter===reads)selected=null;
      return result;
    }
    assert.deepEqual(params,["scope"]);
    return structuredClone(selected);
  }} as unknown as Db;
  const store=new LtvPublishedReleaseStore(db,{async reserve(id){reserved.push(id);return budget;}});
  return {store,draft,plan,calls,reserved,db,patch:(p:Record<string,unknown>)=>{selected={...selected,...p};},
    patchPayload:(p:Record<string,unknown>)=>{payload={...payload,...p};},
    revoke:()=>{selected=null;},denyBudget:()=>{budget=false;},withdraw:(n:number)=>{withdrawAfter=n;}};
}
const auth=async()=>authority;
const now=()=>time;
test("PG provider composes with existing C/D/H report and checks exact approved output",async()=>{
  const f=fixture();
  const discovered=await readLtvFixedReport(f.store,auth,now);
  assert.equal(discovered.status,"ok");
  if(discovered.status!=="ok")throw new Error("not available");
  assert.deepEqual(discovered.report.observedLtv,{numeratorMinor:"500",denominator:5});
  assert.equal(discovered.report.contributionMinor,null);
  const bound=await readLtvFixedReport(f.store,auth,now,discovered.presentation);
  assert.equal(bound.status,"ok");
  assert.deepEqual(f.reserved,[actorId,actorId]);
  assert.equal(f.calls.filter(c=>c.sql.includes("join ltv_security.ltv_frozen_payloads")).length,6);
});
test("shared budget rejection prevents every release read",async()=>{
  const f=fixture();f.denyBudget();
  assert.deepEqual(await readLtvFixedReport(f.store,auth,now),{status:"limited"});
  assert.deepEqual(f.reserved,[actorId]);assert.deepEqual(f.calls,[]);
});
test("invalid actor or mini driver cannot reserve or read",async()=>{
  const f=fixture();
  assert.equal(await f.store.reserveRead({...authority,actorId:"wrong"}),false);
  assert.equal(await f.store.selected("bad scope"),null);
  const mini=new LtvPublishedReleaseStore({...f.db,driver:"mini"},{async reserve(){throw Error("unexpected");}});
  assert.equal(await mini.selected("scope"),null);
  assert.equal(await mini.reserveRead(authority),false);
  assert.deepEqual(f.calls,[]);
});
test("revoked current release has no fallback",async()=>{
  const f=fixture();f.revoke();
  assert.deepEqual(await readLtvFixedReport(f.store,auth,now),{status:"unavailable"});
  assert.equal(await f.store.approval.current(f.draft.scope),null);
  assert.equal(f.calls.some(c=>c.sql.includes("join ltv_security.ltv_frozen_payloads")),false);
});
test("scope substitution and malformed approval rejected",async()=>{
  for(const patch of [{scopeId:"other"},{currency:"USD"},{minimumCustomers:4},
    {manifestDigest:"a".repeat(64)},{validUntilMs:"9007199254740993"},
    {policyRevision:""},{cohortStart:"2026-09-31"}]){
    const f=fixture();f.patch(patch);
    assert.equal(await f.store.selected("scope"),null);
  }
  const f=fixture();
  f.patch({manifest:{...f.draft.manifest,extra:"unexpected"}});
  assert.equal(await f.store.selected("scope"),null);
});
test("source rejects mismatched manifest, changed scope and extra fields",async()=>{
  const f=fixture(),m=f.draft.manifest;
  await assert.rejects(f.store.source.members(f.draft.scope,{...m.membership,digest:"0".repeat(64)}));
  await assert.rejects(f.store.source.members({...f.draft.scope,releaseId:"other"},m.membership));
  f.patchPayload({members:f.draft.payload.members.map(r=>({...r,phone:"unexpected"}))});
  await assert.rejects(f.store.source.members(f.draft.scope,m.membership));
});
test("changed or truncated frozen rows cannot produce a report",async()=>{
  for(const kind of ["truncated","tampered"]){
    const f=fixture();
    f.patchPayload({revenue:kind==="truncated"?[]:f.draft.payload.revenue.map(r=>({...r,minor:"101"}))});
    assert.deepEqual(await readLtvFixedReport(f.store,auth,now),{status:"unavailable"});
  }
});
test("withdrawal during source read prevents publication",async()=>{
  for(const n of [1,2,3]){
    const f=fixture();f.withdraw(n);
    assert.deepEqual(await readLtvFixedReport(f.store,auth,now),{status:"unavailable"});
  }
});
test("independent disclosure requires exact policy, scope, manifest and output",async()=>{
  const f=fixture();
  const input={scopeId:"scope",releaseId:"release",manifestDigest:f.plan.manifestDigest,
    policyRevision:f.plan.disclosurePolicyRevision,outputDigest:f.plan.approvedOutputDigest};
  assert.equal(await f.store.authorizeDisclosure(input),true);
  for(const patch of [{releaseId:"other"},{manifestDigest:"0".repeat(64)},
    {policyRevision:"other"},{outputDigest:"0".repeat(64)}]){
    assert.equal(await f.store.authorizeDisclosure({...input,...patch}),false);
  }
  f.revoke();assert.equal(await f.store.authorizeDisclosure(input),false);
});
