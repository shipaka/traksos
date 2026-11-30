import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCredentialExpiry, type ExpiryReading } from '../src/domain/credentialExpiry.ts';
const p={warningWithinMs:1000,criticalWithinMs:100,maxAgeMs:200};
const now=10000;
const observed=(remaining:number):ExpiryReading=>({status:'observed',atMs:now,expiresAtMs:now+remaining});
test('explicit expiry policy uses exact inclusive thresholds',()=>{
  for(const [remaining,level] of [[1001,'normal'],[1000,'warning'],[101,'warning'],[100,'critical'],[1,'critical'],[0,'expired'],[-1,'expired']] as const)
    assert.equal(assessCredentialExpiry(observed(remaining),p,now).level,level);
});
test('missing, future, stale and unavailable data never imply healthy or expired',()=>{
  for(const reading of [null,{status:'observed',atMs:now-201,expiresAtMs:now-1},{status:'unavailable',atMs:now},{status:'observed',atMs:now+1,expiresAtMs:now+10},{status:'observed',atMs:now,expiresAtMs:NaN}] as const)
    assert.equal(assessCredentialExpiry(reading,p,now).level,'unknown');
  assert.equal(assessCredentialExpiry({status:'observed',atMs:now-200,expiresAtMs:now+1},p,now).level,'critical');
});
test('fresh TLS chain expiry evidence does not invent an expiration date',()=>{
  assert.deepEqual(assessCredentialExpiry({status:'expired_certificate',atMs:now},p,now),
    {level:'expired',reason:'expired',observedAtMs:now,expiresAtMs:null,remainingMs:null});
  assert.equal(assessCredentialExpiry({status:'expired_certificate',atMs:now-201},p,now).level,'unknown');
});
test('invalid policy rejected before any assessment',()=>{
  for(const policy of [{...p,criticalWithinMs:1000},{...p,maxAgeMs:0},{...p,warningWithinMs:Infinity}])
    assert.throws(()=>assessCredentialExpiry(null,policy,now),RangeError);
});
