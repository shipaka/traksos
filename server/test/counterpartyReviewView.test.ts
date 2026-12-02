import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeCounterpartyReview,counterpartyContextValid,type CounterpartyReviewContext,type CounterpartyReviewEnvelope}
  from '../../web/src/screens/counterpartyReviewView.ts';
const id='00000000-0000-4000-8000-000000000001',at='2026-12-01T10:00:00.000Z',now=Date.parse(at)+1000;
const context:CounterpartyReviewContext={allowed:true,documentId:id,sessionGeneration:'s1',grantGeneration:'g1',requestGeneration:'r1',expiresAtMs:now+10000};
const evidence={sourceId:'private-source',evidenceId:'private-evidence',observedAt:at};
const payload={documentId:id,asOf:at,coverage:'complete',status:'matched_evidence',source:'tochka_local_invoice_journal',
  snapshotCoverage:'complete',evidenceCoverage:'complete',missingHistoricalFields:['bankDetails'],
  paymentAuthorized:false,automaticCorrection:false,fields:[{field:'inn',status:'matched',evidence:[evidence]}]};
const envelope=(p:unknown=payload):CounterpartyReviewEnvelope=>({documentId:id,sessionGeneration:'s1',grantGeneration:'g1',
  requestGeneration:'r1',receivedAtMs:now,payload:p});
test('matched projection has only labels/counts/times, never raw IDs or payment capability',()=>{
  const v=decodeCounterpartyReview(context,envelope(),now)!;
  assert.equal(v.matched,true);assert.equal(v.rows[0]?.label,'ИНН');assert.equal(v.rows[0]?.evidenceCount,1);
  assert.ok(!JSON.stringify(v).includes('private-'));assert.ok(!JSON.stringify(v).includes(id));
});
test('each discrepancy and unavailable state remains distinct',()=>{
  for(const status of ['mismatch','conflicting','missing_document','missing_evidence','stale_evidence']){
    const ev=status==='missing_evidence'?[]:status==='conflicting'?[evidence,{...evidence,evidenceId:'second'}]:[evidence];
    const v=decodeCounterpartyReview(context,envelope({...payload,status:'requires_review',fields:[{field:'inn',status,evidence:ev}]}),now);
    assert.equal(v?.matched,false);assert.equal(v?.rows[0]?.status,status);
  }
  const v=decodeCounterpartyReview(context,envelope({...payload,coverage:'partial',snapshotCoverage:'partial',
    evidenceCoverage:'unavailable',status:'requires_review',fields:[{field:'inn',status:'missing_evidence',evidence:[]}]}),now);
  assert.equal(v?.evidenceCoverage,'unavailable');assert.equal(v?.snapshotCoverage,'partial');
});
test('foreign document, session, grant and request generation fail closed',()=>{
  for(const key of ['documentId','sessionGeneration','grantGeneration','requestGeneration'] as const)
    assert.equal(decodeCounterpartyReview(context,{...envelope(),[key]:'other'},now),null);
  assert.equal(decodeCounterpartyReview(context,envelope({...payload,documentId:'other'}),now),null);
  assert.equal(decodeCounterpartyReview({...context,allowed:false},envelope(),now),null);
});
test('expired permission, stale response, future timestamp and stale server result hidden',()=>{
  assert.equal(counterpartyContextValid(context,context.expiresAtMs),false);
  assert.equal(decodeCounterpartyReview(context,{...envelope(),receivedAtMs:now+1},now),null);
  assert.equal(decodeCounterpartyReview(context,{...envelope(),receivedAtMs:now-30000},now),null);
  assert.equal(decodeCounterpartyReview(context,envelope({...payload,asOf:'2026-12-01T10:00:02.000Z'}),now),null);
  assert.equal(decodeCounterpartyReview(context,envelope({...payload,asOf:'2026-12-01T09:59:30.000Z'}),now),null);
});
test('reject unknown or unsafe fields and inconsistent aggregate statuses',()=>{
  for(const patch of [{paymentAuthorized:true},{automaticCorrection:true},{status:'requires_review'},
    {coverage:'complete',evidenceCoverage:'partial'},{rawRequisites:'private'},{source:'unknown'},
    {missingHistoricalFields:['inn']},{fields:[]},{fields:[...payload.fields,...payload.fields]}]){
    assert.equal(decodeCounterpartyReview(context,envelope({...payload,...patch}),now),null);
  }
});
test('malformed, duplicated or future evidence and contradictory timestamps denied',()=>{
  for(const ev of [[evidence,evidence],[{...evidence,observedAt:'2026-12-01T10:01:00.000Z'}],
    [{...evidence,rawValue:'private'}],[],Array.from({length:101},(_,i)=>({...evidence,evidenceId:String(i)}))]){
    assert.equal(decodeCounterpartyReview(context,envelope({...payload,fields:[{field:'inn',status:'matched',evidence:ev}]}),now),null);
  }
  assert.equal(decodeCounterpartyReview(context,envelope({...payload,fields:[...payload.fields,
    {field:'kpp',status:'matched',evidence:[{...evidence,observedAt:'2026-12-01T09:59:59.000Z'}]}]}),now),null);
});
