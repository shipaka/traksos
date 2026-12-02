import {test} from "node:test";
import assert from "node:assert/strict";
import {assembleLtvPaymentObservation,type LtvObservationRequest,type LtvObservedOrder,
  type LtvObservedPayment,type LtvObservedPosting} from "../src/services/ltvPaymentObservation.ts";
import type {LtvObservedInvoiceReview} from "../src/services/ltvPaymentObservationReview.ts";
import {summarizeLtvObservationGaps} from "../src/services/ltvObservationGaps.ts";
const id=(n:number)=>"00000000-0000-0000-0000-"+String(n).padStart(12,"0");
const customer=id(1),order=id(2),payment=id(3),performer=id(4),other=id(5);
function fixture(){
  const req:LtvObservationRequest={scope:{scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"},
    members:[{id:customer,acquiredOn:"2026-10-02"},{id:other,acquiredOn:"2026-10-03"}]};
  const o=(n:number,createdOn="2026-10-05"):LtvObservedOrder=>({orderId:id(n),customerId:customer,
    performerId:performer,status:"paid",createdOn});
  const p=(n:number,ord:number):LtvObservedPayment=>({paymentId:id(n),orderId:id(ord),kind:"work",
    method:"invoice",provider:"invoice",status:"captured",total:"10000",refunded:"0",
    createdOn:"2026-10-05",updatedOn:"2026-10-06"});
  const orders=[o(2),o(10),o(11),o(12),o(13),o(14),o(15,"2026-10-01"),o(16)];
  const payments=[p(3,2),p(20,11),p(21,11),{...p(22,12),method:"cash"},
    {...p(23,13),refunded:"100"},p(24,14),p(25,16)];
  const postings=(ord:string,pay:string):LtvObservedPosting[]=>[
    {orderId:ord,paymentId:pay,account:"client",kind:"payment",amount:"-10000",performerId:null},
    {orderId:ord,paymentId:pay,account:"performer",kind:"earning",amount:"9000",performerId:performer},
    {orderId:ord,paymentId:pay,account:"platform",kind:"fee",amount:"1000",performerId:null}];
  const observation=assembleLtvPaymentObservation(req,"2026-12-01",orders,payments,
    [...postings(order,payment),...postings(id(16),id(25))]);
  const review:LtvObservedInvoiceReview={...observation.groups.find(g=>g.orderId===order)!.invoice!,
    observationDigest:observation.digest,currency:"RUB",recognizedOn:"2026-10-06",
    recognitionRevision:"bank-v1",evidenceRef:"allocation1",outcome:"reconciled_real_bank_fee"};
  return {req,observation,review,run:(reviews:readonly LtvObservedInvoiceReview[]=[review])=>
    summarizeLtvObservationGaps(observation,observation.digest,reviews)};
}
test("every observed order is assigned exactly one gap or reviewed-candidate bucket",()=>{
  const result=fixture().run();
  assert.equal(result.coverage,"partial");
  assert.equal(result.observedOrders,8);
  assert.equal(result.observedMembers,2);
  assert.equal(result.membersWithoutObservedOrders,1);
  assert.equal(result.ordersWithoutReviewedCandidate,7);
  assert.deepEqual(result.counts,{reviewedInvoiceCandidate:1,invoiceAwaitingIndependentReview:1,
    noPayment:1,multiplePayments:1,unsupportedPayment:1,refundedOrChanged:1,
    unallocatedOrAmbiguous:1,outsideCustomerPeriod:1});
});
test("no independent review leaves both candidate orders pending",()=>{
  const r=fixture().run([]);
  assert.equal(r.counts.invoiceAwaitingIndependentReview,2);
  assert.equal(r.counts.reviewedInvoiceCandidate,0);
  assert.equal(r.ordersWithoutReviewedCandidate,8);
});
test("derived group tampering cannot change diagnostics, raw mutation is rejected",()=>{
  const f=fixture(),before=f.run();
  f.observation.groups.length=0;
  assert.deepEqual(f.run(),before);
  f.observation.payments[0].refunded="1";
  assert.throws(()=>f.run());
});
test("wrong observation pin or mismatched review fails closed",()=>{
  const f=fixture();
  assert.throws(()=>summarizeLtvObservationGaps(f.observation,"a".repeat(64),[]));
  assert.throws(()=>f.run([{...f.review,feeMinor:"1001"}]));
  assert.throws(()=>f.run([f.review,f.review]));
});
test("empty observation is still partial and is not evidence of zero revenue",()=>{
  const f=fixture(),empty=assembleLtvPaymentObservation(f.req,"2026-12-01",[],[],[]);
  const r=summarizeLtvObservationGaps(empty,empty.digest,[]);
  assert.equal(r.coverage,"partial");
  assert.equal(r.membersWithoutObservedOrders,2);
  assert.equal(r.observedOrders,0);
  assert.equal(Object.values(r.counts).reduce((a,b)=>a+b,0),0);
  assert.equal("revenue" in r,false);
});
