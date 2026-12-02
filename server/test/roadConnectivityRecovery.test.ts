import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote,scopeKey} from '../../web/src/roadConnectivityNote.ts';
import {deriveRoadNoteKey,sealRoadNote} from '../../web/src/roadConnectivityCipher.ts';
import {deriveRoadLocalSession} from '../../web/src/roadConnectivitySession.ts';
import {recoverySnapshot,sameRecoverySnapshot,requiresLocalRecovery} from '../../web/src/roadConnectivityRecovery.ts';
import {prepareLocalRecovery} from '../../web/src/roadConnectivityStore.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const key=scopeKey(scope);
const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
const bearer='synthetic-session-bearer-0123456789abcdef';
const otherBearer='synthetic-other-session-0123456789abcdef';
test('exact legacy row is recoverable, without inventing a delivery receipt',async()=>{
  const snap=recoverySnapshot({key,note},scope);
  assert.ok(snap&&snap.kind==='legacy');
  assert.equal(await requiresLocalRecovery(snap,scope,await deriveRoadNoteKey(bearer,scope)),true);
  assert.equal(sameRecoverySnapshot(snap,recoverySnapshot({key,note:{...note}} ,scope)!),true);
});
test('readable encrypted note must use the normal receipt path',async()=>{
  const storageKey=await deriveRoadNoteKey(bearer,scope);
  const sealed=await sealRoadNote(note,scope,storageKey);
  const snap=recoverySnapshot({key,sealed},scope)!;
  assert.equal(await requiresLocalRecovery(snap,scope,storageKey),false);
  assert.equal(await requiresLocalRecovery(snap,scope,await deriveRoadNoteKey(otherBearer,scope)),true);
});
test('replacement ciphertext and changed legacy contents fail exact snapshot comparison',async()=>{
  const storageKey=await deriveRoadNoteKey(bearer,scope);
  const a=recoverySnapshot({key,sealed:await sealRoadNote(note,scope,storageKey)},scope)!;
  const b=recoverySnapshot({key,sealed:await sealRoadNote(note,scope,storageKey)},scope)!;
  const legacy=recoverySnapshot({key,note},scope)!;
  const changed=recoverySnapshot({key,note:{...note,observation:'none'}},scope)!;
  assert.equal(sameRecoverySnapshot(a,b),false);
  assert.equal(sameRecoverySnapshot(a,legacy),false);
  assert.equal(sameRecoverySnapshot(legacy,changed),false);
});
test('foreign keys, malformed legacy, unknown shape and absent row are not recovery candidates',()=>{
  const other={...scope,orderId:'44444444-4444-4444-8444-444444444444'};
  for(const raw of [null,undefined,{key:scopeKey(other),note},{key,note:{...note,orderId:other.orderId}},
    {key,note,extra:true},{key,sealed:{version:99}},{key:scopeKey(other),sealed:{}}])
    assert.equal(recoverySnapshot(raw,scope),null);
});
test('snapshot copies recognized fields instead of retaining mutable row',()=>{
  const raw={key,note:{...note}};
  const a=recoverySnapshot(raw,scope)!;
  raw.note.observation='restored';
  assert.equal(sameRecoverySnapshot(a,recoverySnapshot(raw,scope)!),false);
});
test('revoked session cannot prepare recovery before opening IndexedDB',async()=>{
  const storageKey=await deriveRoadNoteKey(bearer,scope);
  const abort=new AbortController();abort.abort();
  await assert.rejects(prepareLocalRecovery(scope,{storageKey,session:await deriveRoadLocalSession(bearer,scope.accountId),signal:abort.signal,current:()=>true}),/context changed/);
});
