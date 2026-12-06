import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutDraftFingerprint,checkoutDraftExpiry} from '../src/domain/plannedCheckoutDraft.ts';

test('checkout fingerprint is independent of object key order but binds every exact term',()=>{
  const base={version:2,price:{callOut:10000,fee:500},documents:{client:'a',performer:'b',privacy:'c'},times:['start','end'],financialConsent:false};
  const reordered={financialConsent:false,times:['start','end'],documents:{privacy:'c',performer:'b',client:'a'},price:{fee:500,callOut:10000},version:2};
  assert.equal(checkoutDraftFingerprint(base),checkoutDraftFingerprint(reordered));
  for(const changed of [{...base,version:3},{...base,price:{...base.price,fee:501}},
    {...base,documents:{...base.documents,client:'new'}},{...base,times:['end','start']},
    {...base,financialConsent:true}])assert.notEqual(checkoutDraftFingerprint(base),checkoutDraftFingerprint(changed));
  assert.match(checkoutDraftFingerprint(base),/^[a-f0-9]{64}$/);
});
test('checkout fingerprint rejects values that cannot be persisted unambiguously as JSON',()=>{
  for(const value of [undefined,NaN,Infinity,new Date(),{missing:undefined},[1,undefined],1n])
    assert.throws(()=>checkoutDraftFingerprint(value),TypeError);
});
test('checkout expiry is no later than ten minutes or the start of preparation',()=>{
  const now=new Date('2026-12-07T08:00:00.000Z');
  assert.equal(checkoutDraftExpiry(now,'2026-12-07T09:00:00.000Z').toISOString(),'2026-12-07T08:10:00.000Z');
  assert.equal(checkoutDraftExpiry(now,'2026-12-07T08:03:00.000Z').toISOString(),'2026-12-07T08:03:00.000Z');
  for(const start of ['bad','2026-12-07T08:00:00.000Z','2026-12-07T07:59:59.999Z'])
    assert.throws(()=>checkoutDraftExpiry(now,start),RangeError);
});
