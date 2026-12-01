import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validRoadAttempt,roadAttemptState,allowsRoadAttempt} from '../../web/src/roadConnectivityAttempt.ts';
import {recoverySnapshot,sameRecoverySnapshot} from '../../web/src/roadConnectivityRecovery.ts';
import {belongsToRoadSession} from '../../web/src/roadConnectivitySession.ts';
import {markRoadAttempt} from '../../web/src/roadConnectivityStore.ts';
import {createNote,scopeKey} from '../../web/src/roadConnectivityNote.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const key=scopeKey(scope);
const sessionTag='a'.repeat(64);
const sealed={version:2,iv:'01'.repeat(12),ciphertext:'ab'.repeat(24)};
const row={key,sealed,sessionTag};
test('old rows are conservatively uncertain, not fresh',()=>{
  for(const value of [undefined,null,'unknown',false,{}]){
    assert.equal(validRoadAttempt(value),false);
    assert.equal(roadAttemptState(value),'uncertain');
    assert.equal(allowsRoadAttempt(value,true),false);
  }
});
test('only an exact fresh marker permits an automatic attempt',()=>{
  assert.equal(roadAttemptState('fresh'),'fresh');
  assert.equal(allowsRoadAttempt('fresh',true),true);
  assert.equal(allowsRoadAttempt('uncertain',true),false);
  assert.equal(allowsRoadAttempt('uncertain',false),true);
});
test('legacy tagged and untagged sealed rows remain readable',()=>{
  for(const raw of [row,{key,sealed}]){
    const snapshot=recoverySnapshot(raw,scope);
    assert.ok(snapshot&&snapshot.kind==='sealed');
    assert.equal(roadAttemptState(snapshot.attempt),'uncertain');
  }
});
test('strict attempt marker format rejects malformed rows',()=>{
  for(const attempt of ['sent',true,null,undefined]){
    assert.equal(recoverySnapshot({...row,attempt},scope),null);
  }
  assert.equal(recoverySnapshot({key,sealed,attempt:'fresh'},scope),null);
});
test('exact CAS includes marker, even when encrypted payload is unchanged',()=>{
  const fresh=recoverySnapshot({...row,attempt:'fresh'},scope);
  const uncertain=recoverySnapshot({...row,attempt:'uncertain'},scope);
  const legacy=recoverySnapshot(row,scope);
  assert.ok(fresh&&uncertain&&legacy);
  assert.equal(sameRecoverySnapshot(fresh,uncertain),false);
  assert.equal(sameRecoverySnapshot(legacy,uncertain),false);
  assert.equal(sameRecoverySnapshot(uncertain,uncertain),true);
});
test('logout recognizes valid new marker without claiming other sessions or malformed rows',()=>{
  const session={accountId:scope.accountId,sessionTag};
  for(const attempt of ['fresh','uncertain']){
    assert.equal(belongsToRoadSession({...row,attempt},key,session),true);
  }
  assert.equal(belongsToRoadSession({...row,attempt:'sent'},key,session),false);
  assert.equal(belongsToRoadSession({...row,attempt:'fresh',sessionTag:'b'.repeat(64)},key,session),false);
});
test('revoked fence denies durable mark before opening storage',async()=>{
  const abort=new AbortController();abort.abort();
  const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
  await assert.rejects(markRoadAttempt(scope,note,{signal:abort.signal,current:()=>true,storageKey:{} as CryptoKey,session:{accountId:scope.accountId,sessionTag}},true),/context changed/);
});
