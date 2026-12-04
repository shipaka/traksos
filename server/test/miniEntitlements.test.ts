import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {miniHasEntitlement,miniBindingDecision,miniLicenseChallengeBytes,verifyMiniDeviceProof,type MiniDeviceChallenge} from '../src/domain/miniEntitlements.ts';
const id='12345678-1234-4234-8234-123456789abc';
const fingerprint='a'.repeat(64);
test('personal keeps local codes and own history, professional adds guidance and tools',()=>{
 for(const tier of ['PERSONAL','PROFESSIONAL'] as const){
  assert.equal(miniHasEntitlement(tier,'CORE_OFFLINE_REFERENCE'),true);
  assert.equal(miniHasEntitlement(tier,'SHARE_OWN_REPORT'),true);
 }
 assert.equal(miniHasEntitlement('PERSONAL','EXTENDED_GUIDANCE'),false);
 assert.equal(miniHasEntitlement('PROFESSIONAL','EXTENDED_GUIDANCE'),true);
 assert.equal(miniHasEntitlement('PERSONAL','REQUEST_OTHER_HISTORY'),false);
});
test('second device never silently replaces first binding',()=>{
 const x={active:true,proofVerified:true,existingFingerprint:null,candidateFingerprint:fingerprint};
 assert.equal(miniBindingDecision(x),'BIND_FIRST');
 assert.equal(miniBindingDecision({...x,existingFingerprint:fingerprint}),'SAME_DEVICE');
 assert.equal(miniBindingDecision({...x,existingFingerprint:'b'.repeat(64)}),'RECOVERY_REQUIRED');
 assert.equal(miniBindingDecision({...x,proofVerified:false}),'DENY');
 assert.equal(miniBindingDecision({...x,active:false}),'DENY');
});
test('device proof binds account, nonce, purpose and key and expires',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const der=publicKey.export({type:'spki',format:'der'});
 const fp=createHash('sha256').update(der).digest('hex');
 const challenge:MiniDeviceChallenge={accountId:id,challengeId:id,nonce:'c'.repeat(64),purpose:'ACTIVATE',expiresAt:200000};
 const pub=der.toString('base64url');
 const sig=sign('sha256',miniLicenseChallengeBytes(challenge,fp),privateKey).toString('base64url');
 assert.equal(verifyMiniDeviceProof(challenge,pub,sig,199000),fp);
 assert.equal(verifyMiniDeviceProof(challenge,pub,sig,200000),null);
 assert.equal(verifyMiniDeviceProof({...challenge,purpose:'RECOVER'},pub,sig,199000),null);
 assert.equal(verifyMiniDeviceProof({...challenge,nonce:'d'.repeat(64)},pub,sig,199000),null);
 assert.equal(verifyMiniDeviceProof(challenge,pub,sig+'=',199000),null);
 const other=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey.export({type:'spki',format:'der'}).toString('base64url');
 assert.equal(verifyMiniDeviceProof(challenge,other,sig,199000),null);
});
