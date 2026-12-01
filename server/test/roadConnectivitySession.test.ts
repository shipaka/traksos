import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote,scopeKey} from '../../web/src/roadConnectivityNote.ts';
import {deriveRoadNoteKey,sealRoadNote} from '../../web/src/roadConnectivityCipher.ts';
import {deriveRoadLocalSession,localSessionKey,belongsToRoadSession,validSessionTag} from '../../web/src/roadConnectivitySession.ts';
import {recoverySnapshot,sameRecoverySnapshot} from '../../web/src/roadConnectivityRecovery.ts';
import {assertRoadLocalSession} from '../../web/src/roadConnectivityStore.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const other={...scope,accountId:'44444444-4444-4444-8444-444444444444'};
const bearer='synthetic-session-bearer-0123456789abcdef';
const nextBearer='synthetic-other-session-0123456789abcdef';
const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
test('session discriminator is stable per account and bearer, distinct across either boundary',async()=>{
  const a=await deriveRoadLocalSession(bearer,scope.accountId);
  assert.deepEqual(a,await deriveRoadLocalSession(bearer,scope.accountId));
  assert.notEqual(a.sessionTag,(await deriveRoadLocalSession(nextBearer,scope.accountId)).sessionTag);
  assert.notEqual(a.sessionTag,(await deriveRoadLocalSession(bearer,other.accountId)).sessionTag);
  assert.equal(validSessionTag(a.sessionTag),true);
  assert.equal(JSON.stringify(a).includes(bearer),false);
});
test('purge classification accepts only exact tagged row and canonical account/order key',async()=>{
  const a=await deriveRoadLocalSession(bearer,scope.accountId);
  const sealed=await sealRoadNote(note,scope,await deriveRoadNoteKey(bearer,scope));
  const key=scopeKey(scope);
  const row={key,sealed,sessionTag:a.sessionTag};
  assert.equal(belongsToRoadSession(row,key,a),true);
  assert.equal(belongsToRoadSession(row,key,await deriveRoadLocalSession(nextBearer,scope.accountId)),false);
  assert.equal(belongsToRoadSession(row,key,await deriveRoadLocalSession(bearer,other.accountId)),false);
  assert.equal(belongsToRoadSession({...row,key:scopeKey(other)},scopeKey(other),a),false);
  assert.equal(belongsToRoadSession({...row,key:scope.accountId+':not-an-order'},scope.accountId+':not-an-order',a),false);
});
test('untagged and malformed rows survive automatic session selection',async()=>{
  const a=await deriveRoadLocalSession(bearer,scope.accountId);
  const key=scopeKey(scope);
  const sealed=await sealRoadNote(note,scope,await deriveRoadNoteKey(bearer,scope));
  for(const raw of [null,{key,note},{key,sealed},{key,sealed:{version:99},sessionTag:a.sessionTag},
    {key,sealed,sessionTag:a.sessionTag,extra:true}])
    assert.equal(belongsToRoadSession(raw,key,a),false);
});
test('recovery CAS includes tag, even for identical ciphertext',async()=>{
  const a=await deriveRoadLocalSession(bearer,scope.accountId);
  const b=await deriveRoadLocalSession(nextBearer,scope.accountId);
  const key=scopeKey(scope);
  const sealed=await sealRoadNote(note,scope,await deriveRoadNoteKey(bearer,scope));
  const x=recoverySnapshot({key,sealed,sessionTag:a.sessionTag},scope)!;
  assert.equal(sameRecoverySnapshot(x,recoverySnapshot({key,sealed,sessionTag:a.sessionTag},scope)!),true);
  assert.equal(sameRecoverySnapshot(x,recoverySnapshot({key,sealed,sessionTag:b.sessionTag},scope)!),false);
  assert.equal(sameRecoverySnapshot(x,recoverySnapshot({key,sealed},scope)!),false);
  assert.equal(recoverySnapshot({key,sealed,sessionTag:'invalid'},scope),null);
});
test('invalid session identity fails closed',async()=>{
  assert.throws(()=>localSessionKey({accountId:scope.accountId,sessionTag:'invalid'}));
  await assert.rejects(deriveRoadLocalSession('short',scope.accountId));
  await assert.rejects(deriveRoadLocalSession(bearer,'invalid-account'));
});
test('foreign account and expired local fence are rejected before IDB',async()=>{
  const storageKey=await deriveRoadNoteKey(bearer,scope);
  const session=await deriveRoadLocalSession(bearer,scope.accountId);
  const c=new AbortController();
  const fence={storageKey,session,signal:c.signal,current:()=>true};
  await assert.rejects(assertRoadLocalSession(other,fence),/scope mismatch/);
  c.abort();
  await assert.rejects(assertRoadLocalSession(scope,fence),/context changed/);
});
