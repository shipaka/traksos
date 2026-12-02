import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateObservedLtv, type AcquiredCustomer,type LtvEntry } from "../src/domain/customerLifetimeValue.ts";
import { ltvStreamDigest,type LtvCohortScope,type LtvSnapshotManifest,type LtvStreamManifest } from "../src/services/ltvCohortSnapshot.ts";
import { readLtvFixedReport,ltvManifestCommitment,ltvOutputCommitment,projectLtvFixedReport,
  type LtvFixedPlan,type LtvFixedProvider,type LtvReadAuthority } from "../src/services/ltvFixedReport.ts";
import {registerLtvStaffReportRoutes} from "../src/http/ltvStaffReportRoutes.ts";
import { Router,type Ctx } from "../src/http/router.ts";


const time=Date.parse("2026-12-01T10:00:00Z");
const authority:LtvReadAuthority={actorId:"00000000-0000-0000-0000-000000000001",sessionId:"session",authorityEpoch:"epoch1",scopeId:"scope",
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
const now=()=>time;

const assignment="00000000-0000-0000-0000-000000000002";
const path="/api/platform-staff/cabinet/"+assignment+"/observed-ltv";
const c={user:{id:authority.actorId,roles:["client"]},query:new URLSearchParams(),rawBody:"",
 headers:{authorization:"Bearer opaque-token"},params:{assignmentId:assignment}} as unknown as Ctx;
test("staff routes default off, no unbound GET and no admin route",()=>{
 const r=new Router();assert.equal(registerLtvStaffReportRoutes(r),false);
 assert.equal(r.match("GET",path+"/capability"),null);
 const f=fixture();assert.equal(registerLtvStaffReportRoutes(r,{provider:f.provider,authorize:async()=>authority,now}),true);
 assert.equal(r.match("GET",path),null);assert.equal(r.match("POST","/api/admin/analytics/observed-ltv"),null);
 assert.equal(r.match("GET",path+"/capability")?.route.auth,true);
 assert.equal(r.match("POST",path)?.route.auth,true);
});
test("personal account discovery then bound report uses the actual fixed report and shared budget",async()=>{
 const r=new Router(),f=fixture();const seen:string[]=[];
 registerLtvStaffReportRoutes(r,{provider:f.provider,now,authorize:async(actor,hash,id)=>{
   assert.equal(actor,authority.actorId);assert.match(hash,/^[0-9a-f]{64}$/);seen.push(id);
   return id===assignment?authority:null;
 }});
 const discover=r.match("GET",path+"/capability")!,report=r.match("POST",path)!;
 const d=await discover.route.handler(c) as Record<string,unknown>;
 assert.equal(d.status,"available");assert.equal(d.netRevenueMinor,undefined);
 const body={scopeKey:d.scopeKey,generation:d.generation};
 const result=await report.route.handler({...c,body}) as Record<string,unknown>;
 assert.equal(result.netRevenueMinor,"1010");assert.equal(result.scopeKey,d.scopeKey);
 assert.equal(JSON.stringify(result).includes("u000"),false);
 assert.equal(f.calls.filter(x=>x==="budget").length,2);
 assert.ok(seen.length>2&&seen.every(id=>id===assignment));
});
test("wrong assignment, malformed body, filters and wrong actor do not read financial sources",async()=>{
 const r=new Router(),f=fixture();
 registerLtvStaffReportRoutes(r,{provider:f.provider,now,authorize:async(_a,_h,id)=>id===assignment?{...authority,actorId:"other"}:null});
 const discover=r.match("GET",path+"/capability")!,report=r.match("POST",path)!;
 await assert.rejects(async()=>discover.route.handler({...c,params:{assignmentId:"00000000-0000-0000-0000-000000000003"}}),/Нет доступа/);
 await assert.rejects(async()=>discover.route.handler(c),/Нет доступа/);
 await assert.rejects(async()=>discover.route.handler({...c,query:new URLSearchParams("scope=other")}),/ltv_filters/);
 await assert.rejects(async()=>report.route.handler({...c,body:{scopeKey:"a".repeat(64),generation:"b".repeat(64),scope:"other"}}),/ltv_binding/);
 assert.deepEqual(f.calls,[]);
});
test("revoked grant and changed assignment epoch discard old report capability",async()=>{
 const r=new Router(),f=fixture();let allowed=true,epoch="epoch1";
 registerLtvStaffReportRoutes(r,{provider:f.provider,now,authorize:async()=>allowed?{...authority,authorityEpoch:epoch}:null});
 const discover=r.match("GET",path+"/capability")!,report=r.match("POST",path)!;
 const d=await discover.route.handler(c) as Record<string,unknown>;
 const body={scopeKey:d.scopeKey,generation:d.generation};f.calls.length=0;
 epoch="epoch2";assert.deepEqual(await report.route.handler({...c,body}),{status:"unavailable"});
 assert.equal(f.calls.includes("members"),false);
 allowed=false;f.calls.length=0;
 await assert.rejects(async()=>report.route.handler({...c,body}),/Нет доступа/);
 assert.deepEqual(f.calls,[]);
});
test("permission withdrawal during disclosure denies report response",async()=>{
 const r=new Router(),f=fixture();let allowed=true;
 registerLtvStaffReportRoutes(r,{provider:f.provider,now,authorize:async()=>allowed?authority:null});
 const discover=r.match("GET",path+"/capability")!,report=r.match("POST",path)!;
 const d=await discover.route.handler(c) as Record<string,unknown>;
 f.provider.authorizeDisclosure=async()=>{allowed=false;return true;};
 await assert.rejects(async()=>report.route.handler({...c,body:{scopeKey:d.scopeKey,generation:d.generation}}),/Нет доступа/);
});
test("route registration rejects an existing matching route",()=>{
 const r=new Router(),f=fixture();r.get(path+"/capability",true,()=>null);
 assert.throws(()=>registerLtvStaffReportRoutes(r,{provider:f.provider,authorize:async()=>authority}),/collision/);
 assert.equal(r.match("POST",path),null);
});
