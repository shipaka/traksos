import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {verifyExpensePackage,type ExpenseExportTrust,type SignedExpensePayload} from '../src/domain/externalCostSignedPackage.ts';
import {buildExpenseManifest} from '../src/domain/externalCostManifest.ts';

const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const scope={accountingKey:'org-a',serviceKey:'sms',currency:'RUB'};
const day='2026-11-01',asOf='2026-11-02';
const trust:ExpenseExportTrust={enabled:true,publicKey,sourceId:'accounting',keyId:'key-1',scope};
const postings:SignedExpensePayload['postings']=[{operationKey:'billing:p1',sourceRef:'invoice-1',state:'reconciled',category:'variable',kind:'charge',amountMinor:10000}];
const payload:SignedExpensePayload={version:'external-expense-day-v1',sourceId:'accounting',keyId:'key-1',packageId:'daily-1',scope,day,
  postings,manifest:buildExpenseManifest({...scope,day},postings)!,usage:null};
function signed(p:unknown,t=trust,clock=asOf){
  const bytes=Buffer.from(JSON.stringify(p));
  return verifyExpensePackage(bytes,sign(null,bytes,privateKey),t,clock);
}
test('signed exact bytes and configured scope only',()=>{
  assert.equal(signed(payload).status,'verified');
  assert.deepEqual(signed(payload,{...trust,enabled:false}),{status:'rejected',reason:'trust'});
  assert.deepEqual(signed(payload,{...trust,keyId:'other'}),{status:'rejected',reason:'trust'});
  assert.deepEqual(signed(payload,{...trust,scope:{...scope,serviceKey:'bank'}}),{status:'rejected',reason:'scope'});
  const bytes=Buffer.from(JSON.stringify(payload)),sig=sign(null,bytes,privateKey);
  const changed=Buffer.concat([bytes,Buffer.from(' ')]);
  assert.deepEqual(verifyExpensePackage(changed,sig,trust,asOf),{status:'rejected',reason:'signature'});
  const other=generateKeyPairSync('ed25519').publicKey;
  assert.deepEqual(verifyExpensePackage(bytes,sig,{...trust,publicKey:other},asOf),{status:'rejected',reason:'signature'});
});
test('signed but malformed, incomplete or mismatched content is rejected',()=>{
  assert.deepEqual(signed({...payload,unknownField:true}),{status:'rejected',reason:'schema'});
  assert.deepEqual(signed({...payload,postings:[...postings,...postings]}),{status:'rejected',reason:'manifest'});
  assert.deepEqual(signed({...payload,manifest:{...payload.manifest,chargesMinor:5}}),{status:'rejected',reason:'manifest'});
  assert.deepEqual(signed(payload,trust,day),{status:'rejected',reason:'day'});
  assert.deepEqual(signed({...payload,postings:[{...postings[0],state:'estimate'}]}),{status:'rejected',reason:'schema'});
  const empty={...payload,postings:[],manifest:buildExpenseManifest({...scope,day},[])!};
  assert.equal(signed(empty).status,'verified');
  const oversized=Buffer.alloc(256*1024+1);
  assert.deepEqual(verifyExpensePackage(oversized,Buffer.alloc(64),trust,asOf),{status:'rejected',reason:'size'});
});
