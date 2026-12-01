import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
import {inspectRoadDiscard} from '../../web/src/roadConnectivityDiscard.ts';
import {discardUnavailablePending} from '../../web/src/roadConnectivityStore.ts';
import {deriveRoadNoteKey} from '../../web/src/roadConnectivityCipher.ts';
import {deriveRoadLocalSession} from '../../web/src/roadConnectivitySession.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
const at=Date.parse(note.observedAt);
const cap={enabled:true,maxAgeMs:60000};
const missing=async()=>({status:'not_recorded'});
const ack={status:'recorded',recordedAt:note.observedAt,note};
const forbidden=async()=>assert.fail('unexpected policy request');
test('exact receipt takes precedence over discard, regardless of expiry',async()=>{
  assert.deepEqual(await inspectRoadDiscard(note,async()=>ack,forbidden,()=>true,()=>at+90000),{kind:'recorded',receipt:ack});
});
test('strict expiry is evaluated after current policy read',async()=>{
  assert.deepEqual(await inspectRoadDiscard(note,missing,async()=>cap,()=>true,()=>at+60000),{kind:'blocked',reason:'available'});
  assert.deepEqual(await inspectRoadDiscard(note,missing,async()=>cap,()=>true,()=>at+60001),{kind:'eligible',reason:'expired'});
});
test('explicit disabled policy permits consented local-only discard',async()=>{
  assert.deepEqual(await inspectRoadDiscard(note,missing,async()=>({...cap,enabled:false}),()=>true,()=>at),{kind:'eligible',reason:'disabled'});
});
test('future or invalid device clock is not sufficient even when disabled',async()=>{
  for(const time of [at-1,NaN,Infinity,at+0.5]){
    assert.deepEqual(await inspectRoadDiscard(note,missing,async()=>({...cap,enabled:false}),()=>true,()=>time),{kind:'blocked',reason:'clock'});
  }
});
test('malformed or failed policy does not authorize removal',async()=>{
  for(const policy of [null,{enabled:false},{enabled:false,maxAgeMs:0},{enabled:'false',maxAgeMs:60000}]){
    assert.deepEqual(await inspectRoadDiscard(note,missing,async()=>policy,()=>true,()=>at+90000),{kind:'blocked',reason:'policy'});
  }
  await assert.rejects(inspectRoadDiscard(note,missing,async()=>{throw Error('offline');},()=>true,()=>at+90000),/offline/);
});
test('mismatched or ambiguous receipt does not authorize removal',async()=>{
  for(const prior of [{status:'not_recorded',extra:true},{...ack,note:{...note,observation:'none'}},null]){
    await assert.rejects(inspectRoadDiscard(note,async()=>prior,forbidden,()=>true,()=>at+90000),/Unconfirmed receipt/);
  }
});
test('revocation during either read denies the decision',async()=>{
  let live=true;
  await assert.rejects(inspectRoadDiscard(note,async()=>{live=false;return ack;},forbidden,()=>live),/context changed/);
  live=true;
  await assert.rejects(inspectRoadDiscard(note,missing,async()=>{live=false;return cap;},()=>live,()=>at+90000),/context changed/);
});
test('revoked storage fence blocks discard before IDB or inspection',async()=>{
  const bearer='synthetic-session-bearer-0123456789abcdef';
  const storageKey=await deriveRoadNoteKey(bearer,scope);
  const session=await deriveRoadLocalSession(bearer,scope.accountId);
  const abort=new AbortController();abort.abort();
  await assert.rejects(discardUnavailablePending(scope,note,{storageKey,session,signal:abort.signal,current:()=>true},
    async()=>assert.fail('unexpected inspection')),/context changed/);
});
