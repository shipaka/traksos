import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
import {deriveRoadNoteKey,sealRoadNote,openRoadNote,parseSealedRoadNote,sameSealedRoadNote} from '../../web/src/roadConnectivityCipher.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const other={...scope,orderId:'44444444-4444-4444-8444-444444444444'};
const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
const bearer='synthetic-session-bearer-0123456789abcdef';
const different='synthetic-other-session-0123456789abcdef';
test('exact canonical note survives same-session encrypted restore',async()=>{
  const key=await deriveRoadNoteKey(bearer,scope);
  assert.equal(key.extractable,false);
  const sealed=await sealRoadNote(note,scope,key);
  const reloadKey=await deriveRoadNoteKey(bearer,scope);
  assert.deepEqual(await openRoadNote(sealed,scope,reloadKey),note);
  assert.equal(JSON.stringify(sealed).includes(note.id),false);
  assert.equal(JSON.stringify(sealed).includes(bearer),false);
});
test('another session cannot decrypt old ciphertext',async()=>{
  const sealed=await sealRoadNote(note,scope,await deriveRoadNoteKey(bearer,scope));
  await assert.rejects(openRoadNote(sealed,scope,await deriveRoadNoteKey(different,scope)),/Unreadable/);
});
test('AAD and derivation bind ciphertext to original account and order',async()=>{
  const key=await deriveRoadNoteKey(bearer,scope);
  const sealed=await sealRoadNote(note,scope,key);
  await assert.rejects(openRoadNote(sealed,other,key),/Unreadable/);
  await assert.rejects(openRoadNote(sealed,other,await deriveRoadNoteKey(bearer,other)),/Unreadable/);
  await assert.rejects(sealRoadNote(note,other,key),/Invalid local note/);
});
test('random IVs distinguish identical payloads for ciphertext CAS',async()=>{
  const key=await deriveRoadNoteKey(bearer,scope);
  const first=await sealRoadNote(note,scope,key);
  const second=await sealRoadNote(note,scope,key);
  assert.notEqual(first.iv,second.iv);
  assert.equal(sameSealedRoadNote(first,second),false);
  assert.equal(sameSealedRoadNote(first,{...first}),true);
});
test('tampering with ciphertext or IV is rejected',async()=>{
  const key=await deriveRoadNoteKey(bearer,scope);
  const sealed=await sealRoadNote(note,scope,key);
  const flip=(s:string)=>(s[0]==='0'?'1':'0')+s.slice(1);
  await assert.rejects(openRoadNote({...sealed,ciphertext:flip(sealed.ciphertext)},scope,key),/Unreadable/);
  await assert.rejects(openRoadNote({...sealed,iv:flip(sealed.iv)},scope,key),/Unreadable/);
});
test('plaintext, unknown versions and oversized malformed envelopes fail closed',async()=>{
  const key=await deriveRoadNoteKey(bearer,scope);
  const sealed=await sealRoadNote(note,scope,key);
  for(const raw of [note,{...sealed,version:1},{...sealed,extra:'x'},{...sealed,ciphertext:'00'.repeat(2049)},{...sealed,iv:'x'}]){
    assert.equal(parseSealedRoadNote(raw),null);
    await assert.rejects(openRoadNote(raw,scope,key),/Unreadable/);
  }
  await assert.rejects(deriveRoadNoteKey('short',scope),/unavailable/);
});
