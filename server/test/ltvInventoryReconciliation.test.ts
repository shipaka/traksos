import {test} from "node:test";
import assert from "node:assert/strict";
import {ltvInventoryCommitment,ltvInventoryFactDigest,ltvDecisionsCommitment,reconcileLtvInventory,
  type LtvInventory,type LtvRecognitionDecision} from "../src/services/ltvInventoryReconciliation.ts";
import {prepareLtvRelease} from "../src/services/ltvReleasePreparation.ts";

const now=Date.parse("2026-12-01T10:00:00Z");
function fixture(){
  const customer="00000000-0000-0000-0000-000000000001";
  const payment="00000000-0000-0000-0000-000000000002";
  const feeId="invoice-fee:"+payment;
  const i:LtvInventory={
    scope:{scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
      cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"},
    revision:"inventory1",descriptors:{membership:{sourceId:"m",revision:"m1",coverage:"complete"},
      revenue:{sourceId:"r",revision:"r1",coverage:"complete"},costs:{sourceId:"c",revision:"c1",coverage:"complete"}},
    members:[{sourceRef:"member:0",row:{id:customer,acquiredOn:"2026-10-02"}},
      ...Array.from({length:4},(_,n)=>({sourceRef:"member:"+(n+1),row:{id:"inactive"+n,acquiredOn:"2026-10-02"}}))],
    revenue:[{sourceRef:"fee",route:"linked_invoice",paymentId:payment,recognitionRevision:"rec1",
      row:{id:feeId,customerId:customer,currency:"RUB",kind:"platform_fee",minor:"1001",recognizedOn:"2026-10-05"}},
      {sourceRef:"refund",route:"reviewed_finance",row:{id:"refund",customerId:customer,currency:"RUB",
        kind:"fee_refund",minor:"101",recognizedOn:"2026-10-10",originalFeeId:feeId}}],
    costs:[{sourceRef:"cost",route:"reviewed_finance",row:{id:"cost",customerId:customer,currency:"RUB",
      kind:"attributable_cost",minor:"200",recognizedOn:"2026-10-10"}}],
  };
  const inventoryDigest=ltvInventoryCommitment(i);
  const all=[...i.members.map(fact=>({stream:"membership" as const,fact})),
    ...i.revenue.map(fact=>({stream:"revenue" as const,fact})),
    ...i.costs.map(fact=>({stream:"costs" as const,fact}))];
  const decisions:LtvRecognitionDecision[]=all.map(f=>({sourceRef:f.fact.sourceRef,inventoryDigest,
    factDigest:ltvInventoryFactDigest(i.scope,i.revision,f),evidenceRef:"review:"+f.fact.sourceRef,outcome:"verified"}));
  const invoices=[{sourceRef:"fee",entry:i.revenue[0].row}];
  const draft=(d=decisions,obs:Parameters<typeof reconcileLtvInventory>[3]=invoices)=>{
    const r=reconcileLtvInventory(i,"decisions1",d,obs);
    return {r,prepared:prepareLtvRelease({...r,minimumCustomers:5,disclosurePolicyRevision:"policy",validUntilMs:now+60000},now)};
  };
  return {i,decisions,invoices,inventoryDigest,draft};
}
test("exact independent decisions plus invoice corroboration yield reviewable draft",()=>{
  const f=fixture(),{r,prepared}=f.draft();
  assert.deepEqual(r.diagnostics.coverage,{membership:"complete",revenue:"complete",costs:"complete"});
  assert.deepEqual(prepared.proposedReport?.observedLtv,{numeratorMinor:"900",denominator:5});
  assert.equal(prepared.proposedReport?.contributionMinor,"700");
});
test("inventory and decision commitments are order-independent but bind allocation facts",()=>{
  const f=fixture();
  assert.equal(ltvInventoryCommitment({...f.i,members:[...f.i.members].reverse(),revenue:[...f.i.revenue].reverse()}),f.inventoryDigest);
  assert.equal(ltvDecisionsCommitment(f.inventoryDigest,"decisions1",f.decisions),
    ltvDecisionsCommitment(f.inventoryDigest,"decisions1",[...f.decisions].reverse()));
  assert.notEqual(ltvInventoryCommitment({...f.i,revision:"inventory2"}),f.inventoryDigest);
});
test("missing own-fee or refund review makes entire revenue unavailable",()=>{
  for(const ref of ["fee","refund"]){
    const f=fixture(),{r,prepared}=f.draft(f.decisions.filter(d=>d.sourceRef!==ref),ref==="fee"?[]:f.invoices);
    assert.equal(r.diagnostics.coverage.revenue,"partial");
    assert.equal(r.diagnostics.missingDecision,1);
    assert.equal(prepared.proposedPlan,null);
  }
});
test("missing membership review removes that member and associated events without claiming completeness",()=>{
  const f=fixture(),{r,prepared}=f.draft(f.decisions.filter(d=>d.sourceRef!=="member:0"));
  assert.equal(r.members.length,4);assert.equal(r.revenue.length,0);assert.equal(r.costs.length,0);
  assert.equal(r.diagnostics.missingMembership,3);assert.equal(r.diagnostics.coverage.membership,"partial");
  assert.equal(prepared.proposedPlan,null);
});
test("missing cost review preserves revenue but suppresses contribution",()=>{
  const f=fixture(),{r,prepared}=f.draft(f.decisions.filter(d=>d.sourceRef!=="cost"));
  assert.equal(r.diagnostics.coverage.costs,"partial");
  assert.equal(prepared.proposedReport?.netRevenueMinor,"900");
  assert.equal(prepared.proposedReport?.contributionMinor,null);
});
test("missing or nonmatching invoice corroboration cannot create a fee",()=>{
  const f=fixture();
  for(const obs of [[],[{sourceRef:"fee",entry:null}],
    [{sourceRef:"fee",entry:{...f.invoices[0].entry,minor:"1002"}}]]){
    const {r,prepared}=f.draft(f.decisions,obs);
    assert.equal(r.diagnostics.invoiceUnavailable,1);
    assert.equal(r.diagnostics.coverage.revenue,"partial");
    assert.equal(prepared.proposedPlan,null);
  }
});
test("duplicate source or allocation review and unknown decision reject draft",()=>{
  const f=fixture();
  assert.throws(()=>ltvInventoryCommitment({...f.i,members:[...f.i.members,{...f.i.members[0],row:{id:"extra",acquiredOn:"2026-10-02"}}]}));
  assert.throws(()=>f.draft([...f.decisions,f.decisions[0]]));
  assert.throws(()=>f.draft(f.decisions.map((d,n)=>n===1?{...d,evidenceRef:f.decisions[0].evidenceRef}:d)));
  assert.throws(()=>f.draft(f.decisions.map((d,n)=>n===0?{...d,sourceRef:"unknown"}:d)));
});
test("recognition cannot be reused for changed amount, route or inventory",()=>{
  const f=fixture();
  assert.throws(()=>f.draft(f.decisions.map((d,n)=>n===0?{...d,factDigest:"a".repeat(64)}:d)));
  assert.throws(()=>ltvDecisionsCommitment(f.inventoryDigest,"decisions1",f.decisions.map((d,n)=>n===0?{...d,inventoryDigest:"a".repeat(64)}:d)));
  const changed:LtvInventory={...f.i,revenue:f.i.revenue.map((r,n)=>n===0?{sourceRef:r.sourceRef,row:r.row,route:"reviewed_finance"}:r)};
  assert.throws(()=>ltvInventoryCommitment(changed),/invalid finance inventory route/);
});
test("unapproved inventory coverage cannot be promoted by all positive decisions",()=>{
  const f=fixture(),i={...f.i,descriptors:{...f.i.descriptors,revenue:{...f.i.descriptors.revenue,coverage:"partial" as const}}};
  const digest=ltvInventoryCommitment(i);
  const d=f.decisions.map(r=>({...r,inventoryDigest:digest}));
  const r=reconcileLtvInventory(i,"decisions1",d,f.invoices);
  assert.equal(r.diagnostics.coverage.revenue,"partial");
});
