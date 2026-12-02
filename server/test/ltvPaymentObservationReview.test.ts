import {test} from "node:test";
import assert from "node:assert/strict";
import {assembleLtvPaymentObservation,type LtvObservationRequest,type LtvObservedOrder,
  type LtvObservedPayment,type LtvObservedPosting} from "../src/services/ltvPaymentObservation.ts";
import {reviewLtvPaymentObservation,type LtvObservedInvoiceReview} from "../src/services/ltvPaymentObservationReview.ts";

const customer="00000000-0000-0000-0000-000000000001";
const order="00000000-0000-0000-0000-000000000002";
const payment="00000000-0000-0000-0000-000000000003";
const performer="00000000-0000-0000-0000-000000000004";
function fixture(){
  const req:LtvObservationRequest={scope:{scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"},
    members:[{id:customer,acquiredOn:"2026-10-02"}]};
  const orders:LtvObservedOrder[]=[{orderId:order,customerId:customer,performerId:performer,status:"paid",createdOn:"2026-10-05"}];
  const payments:LtvObservedPayment[]=[{paymentId:payment,orderId:order,kind:"work",method:"invoice",provider:"invoice",
    status:"captured",total:"10000",refunded:"0",createdOn:"2026-10-05",updatedOn:"2026-10-06"}];
  const postings:LtvObservedPosting[]=[
    {orderId:order,paymentId:payment,account:"client",kind:"payment",amount:"-10000",performerId:null},
    {orderId:order,paymentId:payment,account:"performer",kind:"earning",amount:"9000",performerId:performer},
    {orderId:order,paymentId:payment,account:"platform",kind:"fee",amount:"1000",performerId:null},
  ];
  const observation=assembleLtvPaymentObservation(req,"2026-12-01",orders,payments,postings);
  const review:LtvObservedInvoiceReview={...observation.groups[0].invoice!,observationDigest:observation.digest,
    currency:"RUB",recognizedOn:"2026-10-06",recognitionRevision:"bank-v1",evidenceRef:"allocation1",
    outcome:"reconciled_real_bank_fee"};
  return {observation,review,run:(reviews:readonly LtvObservedInvoiceReview[]= [review])=>
    reviewLtvPaymentObservation(observation,observation.digest,reviews)};
}
test("exact independent review emits only candidate linked invoice fact, not a decision or full coverage",()=>{
  const f=fixture(),r=f.run();
  assert.equal(r.coverage,"partial");
  assert.deepEqual(r.invoiceFacts,[{sourceRef:"payment:"+payment,route:"linked_invoice",paymentId:payment,
    recognitionRevision:"bank-v1",row:{id:"invoice-fee:"+payment,customerId:customer,currency:"RUB",
      kind:"platform_fee",minor:"1000",recognizedOn:"2026-10-06"}}]);
  assert.equal(r.diagnostics.reviewedInvoices,1);
});
test("absence of reviews does not infer a fee from a balanced ledger",()=>{
  const r=fixture().run([]);
  assert.deepEqual(r.invoiceFacts,[]);
  assert.equal(r.diagnostics.candidateInvoices,1);
  assert.equal(r.diagnostics.unreviewedOrders,1);
});
test("wrong observation digest, changed fee, gross, client or group cannot reuse independent review",()=>{
  const f=fixture();
  for(const patch of [{observationDigest:"a".repeat(64)},{feeMinor:"1001"},{grossMinor:"10001"},
    {customerId:payment},{groupDigest:"b".repeat(64)},{currency:"USD"},{outcome:"internal"}]){
    assert.throws(()=>f.run([{...f.review,...patch} as LtvObservedInvoiceReview]));
  }
  assert.throws(()=>reviewLtvPaymentObservation(f.observation,"c".repeat(64),[]));
});
test("recognized date must fit the acquisition, order, payment and observation period",()=>{
  const f=fixture();
  for(const recognizedOn of ["2026-10-01","2026-10-04","2026-12-01","2026-09-31"]){
    assert.throws(()=>f.run([{...f.review,recognizedOn}]));
  }
});
test("tampered derived group cannot authorize a different fact; raw rows are independently rechecked",()=>{
  const f=fixture();
  f.observation.groups[0].invoice!.feeMinor="9999";
  assert.equal(f.run().invoiceFacts[0].row.minor,"1000");
  assert.throws(()=>f.run([{...f.review,feeMinor:"9999"}]));
  f.observation.postings[2].amount="9999";
  assert.throws(()=>f.run());
});
test("duplicate or unrelated review cannot become a candidate",()=>{
  const f=fixture();
  assert.throws(()=>f.run([f.review,f.review]));
  assert.throws(()=>f.run([{...f.review,paymentId:order}]));
});
