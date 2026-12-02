import {test} from "node:test";
import assert from "node:assert/strict";
import {assembleLtvPaymentObservation,type LtvObservationRequest} from "../src/services/ltvPaymentObservation.ts";
import {reviewLtvPaymentObservation,type LtvObservedInvoiceReview} from "../src/services/ltvPaymentObservationReview.ts";
import {ltvObservationReviewCommitment} from "../src/services/ltvObservationReviewSource.ts";
import {ltvInventoryCommitment,type LtvInventory,type LtvFinancialFact} from "../src/services/ltvInventoryReconciliation.ts";
import {compareLtvObservationInventory} from "../src/services/ltvObservationInventoryBridge.ts";
const id=(n:number)=>"00000000-0000-0000-0000-"+String(n).padStart(12,"0");
function fixture(){
  const req:LtvObservationRequest={scope:{scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"},
    members:[{id:id(1),acquiredOn:"2026-10-02"}]};
  const observation=assembleLtvPaymentObservation(req,"2026-12-01",
    [{orderId:id(2),customerId:id(1),performerId:id(4),status:"paid",createdOn:"2026-10-05"}],
    [{paymentId:id(3),orderId:id(2),kind:"work",method:"invoice",provider:"invoice",status:"captured",
      total:"10000",refunded:"0",createdOn:"2026-10-05",updatedOn:"2026-10-06"}],
    [{orderId:id(2),paymentId:id(3),account:"client",kind:"payment",amount:"-10000",performerId:null},
      {orderId:id(2),paymentId:id(3),account:"performer",kind:"earning",amount:"9000",performerId:id(4)},
      {orderId:id(2),paymentId:id(3),account:"platform",kind:"fee",amount:"1000",performerId:null}]);
  const reviews:LtvObservedInvoiceReview[]=[{...observation.groups[0].invoice!,observationDigest:observation.digest,
    currency:"RUB",recognizedOn:"2026-10-06",recognitionRevision:"bank-v1",evidenceRef:"allocation1",
    outcome:"reconciled_real_bank_fee"}];
  const facts=reviewLtvPaymentObservation(observation,observation.digest,reviews).invoiceFacts;
  const inventory:LtvInventory={scope:{...req.scope},revision:"inventory1",
    descriptors:{membership:{sourceId:"m",revision:"m1",coverage:"complete"},
      revenue:{sourceId:"r",revision:"r1",coverage:"complete"},costs:{sourceId:"c",revision:"c1",coverage:"unknown"}},
    members:req.members.map(row=>({sourceRef:"member:"+row.id,row:{...row}})),revenue:facts,costs:[]};
  const pins=(i:LtvInventory=inventory,r:readonly LtvObservedInvoiceReview[]=reviews)=>({
    observationDigest:observation.digest,reviewRevision:"review1",
    reviewDigest:ltvObservationReviewCommitment(observation,observation.digest,"review1",r),
    inventoryDigest:ltvInventoryCommitment(i)});
  const run=(i:LtvInventory=inventory,r:readonly LtvObservedInvoiceReview[]=reviews)=>
    compareLtvObservationInventory(observation,r,i,pins(i,r));
  return {observation,reviews,inventory,pins,run};
}
test("exact independently pinned invoice and member match remains partial",()=>{
  const f=fixture(),r=f.run();
  assert.equal(r.coverage,"partial");
  assert.deepEqual(r.counts,{reviewedCandidates:1,inventoryInvoices:1,exactMatches:1,
    candidateMissingFromInventory:0,inventoryMissingCandidate:0,differentFact:0});
  assert.equal("revenue" in r,false);
});
test("missing candidate or inventory row are separate unknowns",()=>{
  const f=fixture();
  assert.equal(f.run({...f.inventory,revenue:[]}).counts.candidateMissingFromInventory,1);
  assert.equal(f.run(f.inventory,[]).counts.inventoryMissingCandidate,1);
});
test("same payment with changed amount, review revision, date or source identity is not exact",()=>{
  const f=fixture(),fact=f.inventory.revenue[0] as Extract<LtvFinancialFact,{route:"linked_invoice"}>;
  for(const changed of [{...fact,row:{...fact.row,minor:"999"}},
    {...fact,recognitionRevision:"bank-v2"},{...fact,row:{...fact.row,recognizedOn:"2026-10-07"}},
    {...fact,sourceRef:"different"}]){
    const r=f.run({...f.inventory,revenue:[changed]});
    assert.equal(r.counts.differentFact,1);assert.equal(r.counts.exactMatches,0);
  }
});
test("scope and complete observed member identity must match, even with no invoices",()=>{
  const f=fixture();
  assert.throws(()=>f.run({...f.inventory,scope:{...f.inventory.scope,releaseId:"other"},revenue:[]},[]),/scope mismatch/);
  assert.throws(()=>f.run({...f.inventory,members:[],revenue:[]},[]),/membership mismatch/);
  assert.throws(()=>f.run({...f.inventory,members:f.inventory.members.map(m=>({...m,row:{...m.row,acquiredOn:"2026-10-03"}}))}),/membership mismatch/);
});
test("changed review or inventory cannot reuse earlier independent pins",()=>{
  const f=fixture(),pins=f.pins();
  assert.throws(()=>compareLtvObservationInventory(f.observation,[],f.inventory,pins),/review commitment mismatch/);
  assert.throws(()=>compareLtvObservationInventory(f.observation,f.reviews,{...f.inventory,revenue:[]},pins),/inventory commitment mismatch/);
});
test("non-invoice revenue or costs are not corroborated by the observation",()=>{
  const f=fixture(),i:LtvInventory={...f.inventory,revenue:[...f.inventory.revenue,
    {sourceRef:"other-fee",route:"reviewed_finance",row:{id:"other-fee",customerId:id(1),currency:"RUB",
      kind:"platform_fee",minor:"200",recognizedOn:"2026-10-08"}}],
    costs:[{sourceRef:"cost",route:"reviewed_finance",row:{id:"cost",customerId:id(1),currency:"RUB",
      kind:"attributable_cost",minor:"100",recognizedOn:"2026-10-08"}}]};
  assert.deepEqual(f.run(i).counts,f.run().counts);
  assert.equal(f.run(i).coverage,"partial");
});
