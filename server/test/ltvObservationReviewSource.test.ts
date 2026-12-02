import {test} from "node:test";
import assert from "node:assert/strict";
import {assembleLtvPaymentObservation,type LtvObservationRequest} from "../src/services/ltvPaymentObservation.ts";
import type {LtvObservedInvoiceReview} from "../src/services/ltvPaymentObservationReview.ts";
import {collectLtvObservationReviews,ltvObservationReviewCommitment,type LtvObservationReviewPin,
  type LtvObservationReviewSource} from "../src/services/ltvObservationReviewSource.ts";
const id=(n:number)=>"00000000-0000-0000-0000-"+String(n).padStart(12,"0");
function fixture(){
  const req:LtvObservationRequest={scope:{scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"},
    members:[{id:id(1),acquiredOn:"2026-10-02"}]};
  const observation=assembleLtvPaymentObservation(req,"2026-12-01",
    [2,5].map(n=>({orderId:id(n),customerId:id(1),performerId:id(4),status:"paid",createdOn:"2026-10-05"})),
    [[2,3],[5,6]].map(([o,p])=>({paymentId:id(p),orderId:id(o),kind:"work",method:"invoice",provider:"invoice",
      status:"captured",total:"10000",refunded:"0",createdOn:"2026-10-05",updatedOn:"2026-10-06"})),
    [[2,3],[5,6]].flatMap(([o,p])=>[
      {orderId:id(o),paymentId:id(p),account:"client",kind:"payment",amount:"-10000",performerId:null},
      {orderId:id(o),paymentId:id(p),account:"performer",kind:"earning",amount:"9000",performerId:id(4)},
      {orderId:id(o),paymentId:id(p),account:"platform",kind:"fee",amount:"1000",performerId:null}]));
  const rows:LtvObservedInvoiceReview[]=observation.groups.map((g,i)=>({...g.invoice!,
    observationDigest:observation.digest,currency:"RUB",recognizedOn:"2026-10-06",recognitionRevision:"bank-v1",
    evidenceRef:"allocation"+i,outcome:"reconciled_real_bank_fee"}));
  const pin:LtvObservationReviewPin={observationDigest:observation.digest,revision:"review-1",generation:"g1",count:rows.length,
    reviewDigest:ltvObservationReviewCommitment(observation,observation.digest,"review-1",rows)};
  return {observation,rows,pin,run:(current:()=>Promise<LtvObservationReviewPin|null>,
    read:LtvObservationReviewSource["read"])=>
    collectLtvObservationReviews(observation,observation.digest,{current},{read})};
}
test("exact independently pinned rows produce internal partial results with bounded read",async()=>{
  const f=fixture();let calls=0;
  const r=await f.run(async()=>{calls++;return f.pin;},async(scope,revision,digest,limit)=>{
    assert.equal(scope.scopeId,"scope");assert.equal(revision,"review-1");
    assert.equal(digest,f.observation.digest);assert.equal(limit,3);return [...f.rows].reverse();
  });
  assert.equal(calls,2);assert.equal(r.status,"collected");
  if(r.status!=="collected")assert.fail();
  assert.equal(r.review.coverage,"partial");
  assert.equal(r.gaps.counts.reviewedInvoiceCandidate,2);
});
test("missing or malformed authority does not read review source",async()=>{
  const f=fixture();
  for(const pin of [null,{...f.pin,count:-1},{...f.pin,observationDigest:"a".repeat(64)}]){
    const r=await f.run(async()=>pin,async()=>assert.fail("source read"));
    assert.deepEqual(r,{status:"unavailable",reason:"approval_missing"});
  }
});
test("truncated, extra, duplicate or changed review rows cannot reuse manifest",async()=>{
  const f=fixture();
  for(const rows of [[],[...f.rows,f.rows[0]],[f.rows[0],f.rows[0]],
    [{...f.rows[0],recognizedOn:"2026-10-07"},f.rows[1]],
    [{...f.rows[0],evidenceRef:"different"},f.rows[1]]]){
    assert.deepEqual(await f.run(async()=>f.pin,async()=>rows),{status:"unavailable",reason:"source_mismatch"});
  }
});
test("revoked or changed generation during source read discards candidate result",async()=>{
  const f=fixture();
  for(const final of [null,{...f.pin,generation:"g2"},{...f.pin,reviewDigest:"b".repeat(64)}]){
    let calls=0;
    assert.deepEqual(await f.run(async()=>++calls===1?f.pin:final,async()=>f.rows),
      {status:"unavailable",reason:"approval_changed"});
  }
});
test("raw observation tampering is refused before authority or source access",async()=>{
  const f=fixture();f.observation.postings[0].amount="9999";
  assert.deepEqual(await f.run(async()=>assert.fail("authority read"),async()=>assert.fail("source read")),
    {status:"unavailable",reason:"invalid_observation"});
});
test("source failure is not an empty or successful review",async()=>{
  const f=fixture();
  assert.deepEqual(await f.run(async()=>f.pin,async()=>{throw Error("offline");}),
    {status:"unavailable",reason:"source_unavailable"});
});
test("independently approved empty review set stays partial",async()=>{
  const f=fixture(),pin={...f.pin,count:0,reviewDigest:ltvObservationReviewCommitment(f.observation,
    f.observation.digest,f.pin.revision,[])};
  const r=await f.run(async()=>pin,async(_s,_r,_d,limit)=>{assert.equal(limit,1);return [];});
  if(r.status!=="collected")assert.fail();
  assert.equal(r.review.coverage,"partial");
  assert.equal(r.gaps.counts.invoiceAwaitingIndependentReview,2);
});
