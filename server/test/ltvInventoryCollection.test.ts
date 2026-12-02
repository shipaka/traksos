import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db} from "../src/db/index.ts";
import {collectLtvRelease,createLinkedInvoiceCorroborator,type LtvInventoryApproval} from "../src/services/ltvInventoryCollection.ts";
import {ltvInventoryCommitment,ltvDecisionsCommitment,ltvInventoryFactDigest,
  type LtvInventory,type LtvRecognitionDecision} from "../src/services/ltvInventoryReconciliation.ts";
import type {LinkedFeeRecognition} from "../src/services/ltvLinkedFeeEvidence.ts";

const time=Date.parse("2026-12-01T10:00:00Z");
const customer="00000000-0000-0000-0000-000000000001";
const payment="00000000-0000-0000-0000-000000000002";
const order="00000000-0000-0000-0000-000000000003";
const performer="00000000-0000-0000-0000-000000000004";
function fixture(){
  const scope={scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"};
  const i:LtvInventory={scope,revision:"i1",descriptors:{membership:{sourceId:"m",revision:"m1",coverage:"complete"},
    revenue:{sourceId:"r",revision:"r1",coverage:"complete"},costs:{sourceId:"c",revision:"c1",coverage:"unknown"}},
    members:[{sourceRef:"member0",row:{id:customer,acquiredOn:"2026-10-02"}},
      ...Array.from({length:4},(_,n)=>({sourceRef:"member"+(n+1),row:{id:"inactive"+n,acquiredOn:"2026-10-02"}}))],
    revenue:[{sourceRef:"fee",route:"linked_invoice",paymentId:payment,recognitionRevision:"rec1",
      row:{id:"invoice-fee:"+payment,customerId:customer,currency:"RUB",kind:"platform_fee",
        minor:"100",recognizedOn:"2026-10-05"}}],costs:[]};
  const inventoryDigest=ltvInventoryCommitment(i);
  const decisions:LtvRecognitionDecision[]=[...i.members.map(fact=>({stream:"membership" as const,fact})),
    ...i.revenue.map(fact=>({stream:"revenue" as const,fact}))].map(f=>({
      sourceRef:f.fact.sourceRef,factDigest:ltvInventoryFactDigest(scope,i.revision,f),inventoryDigest,
      evidenceRef:"review:"+f.fact.sourceRef,outcome:"verified"}));
  const approval:LtvInventoryApproval={inventoryRevision:i.revision,inventoryDigest,decisionsRevision:"d1",
    decisionsDigest:ltvDecisionsCommitment(inventoryDigest,"d1",decisions)};
  const calls:string[]=[];
  const request={scope,minimumCustomers:5,disclosurePolicyRevision:"policy",validUntilMs:time+60000};
  const authority={async current(){calls.push("approval");return approval;}};
  const source={async inventory(_s:typeof scope,revision:string){calls.push("inventory");assert.equal(revision,"i1");return i;},
    async decisions(_s:typeof scope,revision:string){calls.push("decisions");assert.equal(revision,"d1");return decisions;}};
  const invoice={async read(){calls.push("invoice");return i.revenue[0].row;}};
  const run=()=>collectLtvRelease(request,authority,source,invoice,()=>time);
  return {i,decisions,approval,calls,request,authority,source,invoice,run};
}
test("collector pins both independent commitments and returns review draft only",async()=>{
  const f=fixture(),r=await f.run();
  assert.equal(r.status,"draft");if(r.status!=="draft")throw Error("no draft");
  assert.equal(r.draft.status,"review_required");
  assert.deepEqual(r.draft.proposedReport?.observedLtv,{numeratorMinor:"100",denominator:5});
  assert.equal(r.draft.proposedReport?.contributionMinor,null);
  assert.deepEqual(f.calls,["approval","inventory","decisions","invoice","approval"]);
});
test("no independent approval means no source or invoice reads",async()=>{
  const f=fixture();
  const r=await collectLtvRelease(f.request,{async current(){return null;}},f.source,f.invoice,()=>time);
  assert.deepEqual(r,{status:"unavailable",reason:"approval_missing"});
  assert.deepEqual(f.calls,[]);
});
test("altered inventory or decisions stop before any invoice read",async()=>{
  for(const kind of ["inventory","decisions"]){
    const f=fixture();
    if(kind==="inventory")f.i.revenue[0].row.minor="101";
    else f.decisions[0].evidenceRef="other";
    assert.deepEqual(await f.run(),{status:"unavailable",reason:"source_mismatch"});
    assert.equal(f.calls.includes("invoice"),false);
  }
});
test("same scope with withdrawn or changed approval after reading cannot produce draft",async()=>{
  for(const final of [null,{...fixture().approval,decisionsRevision:"changed"}]){
    const f=fixture();let reads=0;
    const r=await collectLtvRelease(f.request,{async current(){return ++reads===1?f.approval:final;}},
      f.source,f.invoice,()=>time);
    assert.deepEqual(r,{status:"unavailable",reason:"approval_changed"});
  }
});
test("unavailable invoice suppresses revenue; I/O error aborts collection",async()=>{
  const f=fixture();
  const r=await collectLtvRelease(f.request,f.authority,f.source,{async read(){return null;}},()=>time);
  if(r.status!=="draft")throw Error("no draft");
  assert.equal(r.diagnostics.invoiceUnavailable,1);
  assert.equal(r.draft.proposedPlan,null);
  const broken=await collectLtvRelease(f.request,f.authority,f.source,{async read(){throw Error("I/O");}},()=>time);
  assert.deepEqual(broken,{status:"unavailable",reason:"source_mismatch"});
});
test("actual B reader corroborates only independently reconciled linked invoice fee",async()=>{
  const f=fixture();
  const db={driver:"pg",async tx(fn:(q:unknown)=>unknown){return fn({
    async one(){return {paymentId:payment,orderId:order,customerId:customer,performerId:performer,
      method:"invoice",provider:"invoice",status:"captured",total:"1000",refunded:"0",paymentCount:"1",todayMsk:"2026-12-01"};},
    async query(sql:string){
      if(sql.startsWith("set transaction"))return [];
      return [
        {orderId:order,paymentId:payment,account:"client",kind:"payment",amount:"-1000",performerId:null},
        {orderId:order,paymentId:payment,account:"performer",kind:"earning",amount:"900",performerId:performer},
        {orderId:order,paymentId:payment,account:"platform",kind:"fee",amount:"100",performerId:null},
      ];
    },
  });}} as unknown as Db;
  const recognized:LinkedFeeRecognition={async approved(_q,c){return {...c,outcome:"reconciled_real_bank_fee",
    recognizedOn:"2026-10-05",statementEvidenceId:"bank-allocation"};}};
  const good=await collectLtvRelease(f.request,f.authority,f.source,createLinkedInvoiceCorroborator(db,recognized),()=>time);
  if(good.status!=="draft")throw Error("no draft");
  assert.equal(good.draft.proposedReport?.confirmedFeesMinor,"100");
  const bad=await collectLtvRelease(f.request,f.authority,f.source,createLinkedInvoiceCorroborator(db,{async approved(){return null;}}),()=>time);
  if(bad.status!=="draft")throw Error("no draft");
  assert.equal(bad.draft.proposedPlan,null);
});
