import test from 'node:test';
import assert from 'node:assert/strict';
import {newConfirmDraft,newEmergencyDraft,boundedText,appliedPoints,paymentTime,orderDecisionReadback} from '../../web/src/screens/orderActionsQa20261210.ts';
test('each order confirmation has its own draft and reasons',()=>{
  const a=newConfirmDraft(),b=newConfirmDraft();a.reasons.extras='local';a.mode='extras';a.pending=true;
  assert.equal(b.reasons.extras,'');assert.equal(b.mode,null);assert.equal(b.pending,false);
  const x=newEmergencyDraft(),y=newEmergencyDraft();x.reason='only x';assert.equal(y.reason,'');
});
test('support and contest lengths are validated without losing text',()=>{
  assert.equal(boundedText('a'.repeat(2000),5,2000),true);
  assert.equal(boundedText('a'.repeat(2001),5,2000),false);
  assert.equal(boundedText('a'.repeat(1001),5,1000),false);
  assert.equal(boundedText('  a ',5,1000),false);
});
test('applied points are capped and invalid values cannot become a negative discount',()=>{
  assert.equal(appliedPoints(true,7500,10000),7500);
  assert.equal(appliedPoints(true,15000,10000),10000);
  assert.equal(appliedPoints(false,7500,10000),0);
  assert.equal(appliedPoints(true,-1,10000),0);
  assert.equal(appliedPoints(true,7500,0),0);
});
test('payment date never invents missing time',()=>{
  assert.equal(paymentTime('2026-12-10T00:00:00Z',x=>x),'2026-12-10T00:00:00Z');
  assert.equal(paymentTime(null,x=>x),'Дата операции не указана');
});

test('decision lock can be released only after an exact authorized order read',()=>{
  assert.equal(orderDecisionReadback({id:'a',you:'client',status:'awaiting_confirmation'},'a'),true);
  assert.equal(orderDecisionReadback({id:'b',you:'client',status:'awaiting_confirmation'},'a'),false);
  assert.equal(orderDecisionReadback({id:'a',you:'admin',status:'awaiting_confirmation'},'a'),false);
  assert.equal(orderDecisionReadback({id:'a',you:'client'},'a'),false);
  assert.equal(orderDecisionReadback(null,'a'),false);
});
