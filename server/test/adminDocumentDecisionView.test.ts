import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeDecisionHistory,makePendingDecision,decodeDecisionReceipt,matchesPending} from '../../web/src/screens/adminDocumentDecisionView.ts';
const paymentId='11111111-1111-4111-8111-111111111111';
const actorId='22222222-2222-4222-8222-222222222222';
const requestId='33333333-3333-4333-8333-333333333333';
const evidenceVersion='a'.repeat(64);
const boundaries={coverage:'partial',automaticResolution:false,settlementConfirmed:false};
const entry={id:'8',actorId,requestId,evidenceVersion,decision:'investigate',createdAt:'2026-11-30T00:00:00Z'};
const raw={...boundaries,paymentId,reasons:['issuance_unknown'],evidenceVersion,groupTruncated:false,
  latestDecisionId:'8',history:[entry],historyTruncated:false};
test('history and immutable request are bound to exact payment, evidence and last event',()=>{
  const h=decodeDecisionHistory(raw,paymentId);
  assert.deepEqual(makePendingDecision(h,actorId,'reviewed_local',requestId),
    {paymentId,actorId,input:{requestId,evidenceVersion,expectedLastDecisionId:'8',decision:'reviewed_local'}});
  assert.throws(()=>decodeDecisionHistory(raw,actorId));
  assert.throws(()=>decodeDecisionHistory({...raw,latestDecisionId:'9'},paymentId));
  assert.throws(()=>decodeDecisionHistory({...raw,history:[entry,entry]},paymentId));
  assert.throws(()=>decodeDecisionHistory({...raw,settlementConfirmed:true},paymentId));
});
test('incomplete or absent signals do not authorize a new observation',()=>{
  const h=decodeDecisionHistory({...raw,groupTruncated:true,evidenceVersion:null},paymentId);
  assert.throws(()=>makePendingDecision(h,actorId,'investigate',requestId));
  assert.throws(()=>makePendingDecision(decodeDecisionHistory({...raw,reasons:[]},paymentId),actorId,'investigate',requestId));
  assert.throws(()=>decodeDecisionHistory({...raw,groupTruncated:true},paymentId));
});
test('receipt and recovery accept only the exact pending action and actor',()=>{
  const p=makePendingDecision(decodeDecisionHistory(raw,paymentId),actorId,'investigate',requestId);
  assert.equal(decodeDecisionReceipt({...boundaries,decision:entry,replayed:true},p).id,'8');
  assert.equal(matchesPending({...entry,decision:'investigate'},p),true);
  assert.throws(()=>decodeDecisionReceipt({...boundaries,decision:{...entry,actorId:paymentId},replayed:true},p));
  assert.throws(()=>decodeDecisionReceipt({...boundaries,decision:{...entry,decision:'escalate_bank'},replayed:false},p));
  assert.throws(()=>decodeDecisionReceipt({...boundaries,decision:{...entry,evidenceVersion:'b'.repeat(64)},replayed:false},p));
});
