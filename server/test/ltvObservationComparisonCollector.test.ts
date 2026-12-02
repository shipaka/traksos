import {test} from "node:test";
import assert from "node:assert/strict";
import {assembleLtvPaymentObservation,type LtvObservationRequest} from "../src/services/ltvPaymentObservation.ts";
import {ltvObservationReviewCommitment,type LtvObservationReviewSource} from "../src/services/ltvObservationReviewSource.ts";
import {ltvInventoryCommitment,type LtvInventory} from "../src/services/ltvInventoryReconciliation.ts";
import {collectLtvObservationComparison,type LtvComparisonPin,type LtvComparisonAuthority,
  type LtvComparisonInventorySource} from "../src/services/ltvObservationComparisonCollector.ts";
function fixture(){
  const req:LtvObservationRequest={scope:{scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"},
    members:[{id:"00000000-0000-0000-0000-000000000001",acquiredOn:"2026-10-02"}]};
  const o=assembleLtvPaymentObservation(req,"2026-12-01",[],[],[]);
  const i:LtvInventory={scope:{...req.scope},revision:"i1",members:req.members.map(row=>({sourceRef:"member:"+row.id,row})),
    descriptors:{membership:{sourceId:"m",revision:"m1",coverage:"complete"},
      revenue:{sourceId:"r",revision:"r1",coverage:"partial"},costs:{sourceId:"c",revision:"c1",coverage:"unknown"}},
    revenue:[],costs:[]};
  const pin:LtvComparisonPin={scope:{...req.scope},observationDigest:o.digest,generation:"g1",validUntilMs:1000,
    reviewRevision:"r1",reviewDigest:ltvObservationReviewCommitment(o,o.digest,"r1",[]),reviewCount:0,
    inventoryRevision:i.revision,inventoryDigest:ltvInventoryCommitment(i),memberCount:1,revenueCount:0,costCount:0};
  const run=(current:LtvComparisonAuthority["current"]=async()=>pin,
    readReviews:LtvObservationReviewSource["read"]=async()=>[],
    readInventory:LtvComparisonInventorySource["read"]=async()=>i,now:()=>number=()=>100)=>
    collectLtvObservationComparison(o,o.digest,{current},{read:readReviews},{read:readInventory},now);
  return {o,i,pin,run};
}
test("fixed sources read once, joint authority checked three times, result always partial",async()=>{
  const f=fixture();let calls=0;
  const r=await f.run(async()=>{calls++;return f.pin;},async(s,rev,d,limit)=>{
    assert.equal(s.scopeId,"scope");assert.equal(rev,"r1");assert.equal(d,f.o.digest);assert.equal(limit,1);return [];
  },async(_s,rev,limits)=>{assert.equal(rev,"i1");assert.deepEqual(limits,{members:2,revenue:1,costs:1});return f.i;});
  assert.equal(calls,3);
  if(r.status!=="compared")assert.fail();
  assert.equal(r.comparison.coverage,"partial");
});
test("wrong scope, expiry and malformed counts fail before any source read",async()=>{
  const f=fixture();
  for(const pin of [null,{...f.pin,scope:{...f.pin.scope,releaseId:"wrong"}},{...f.pin,validUntilMs:100},
    {...f.pin,reviewCount:-1},{...f.pin,costCount:20001}]){
    assert.deepEqual(await f.run(async()=>pin,async()=>assert.fail("source read")),{
      status:"unavailable",reason:"approval_missing"});
  }
});
test("revocation between source reads blocks inventory access",async()=>{
  const f=fixture();let calls=0;
  assert.deepEqual(await f.run(async()=>++calls===1?f.pin:null,async()=>[],async()=>assert.fail("inventory read")),
    {status:"unavailable",reason:"approval_changed"});
});
test("changed inventory or review generation after reading discards comparison",async()=>{
  const f=fixture();
  for(const last of [{...f.pin,generation:"g2"},{...f.pin,inventoryDigest:"a".repeat(64)},{...f.pin,reviewRevision:"r2"}]){
    let calls=0;
    assert.deepEqual(await f.run(async()=>++calls<3?f.pin:last),{status:"unavailable",reason:"approval_changed"});
  }
});
test("expiration during collection prevents final result",async()=>{
  const f=fixture();let reads=0;
  assert.deepEqual(await f.run(undefined,undefined,undefined,()=>++reads<3?100:1000),
    {status:"unavailable",reason:"approval_changed"});
});
test("wrong inventory revision, rows or count cannot reuse approved digest",async()=>{
  const f=fixture();
  for(const i of [{...f.i,revision:"i2"},{...f.i,members:[]},
    {...f.i,members:f.i.members.map(m=>({...m,row:{...m.row,acquiredOn:"2026-10-03"}}))}]){
    assert.deepEqual(await f.run(undefined,undefined,async()=>i),{status:"unavailable",reason:"source_mismatch"});
  }
});
test("review mismatch stops before inventory read; transport failure is unavailable",async()=>{
  const f=fixture();
  assert.deepEqual(await f.run(async()=>({...f.pin,reviewDigest:"b".repeat(64)}),undefined,
    async()=>assert.fail("inventory read")),{status:"unavailable",reason:"source_mismatch"});
  assert.deepEqual(await f.run(undefined,async()=>{throw Error("offline");}),
    {status:"unavailable",reason:"source_unavailable"});
});
test("clock rollback fails closed",async()=>{
  const f=fixture();let n=0;
  assert.deepEqual(await f.run(undefined,undefined,undefined,()=>++n===1?100:99),
    {status:"unavailable",reason:"source_unavailable"});
});
