import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNote, parseNote, confirmsNote, canTransmit, scopeKey, sameNote } from '../../web/src/roadConnectivityNote.ts';
const scope = {accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const other = {...scope,accountId:'33333333-3333-4333-8333-333333333333'};
const id = '44444444-4444-4444-8444-444444444444';
const at = '2026-11-30T14:00:00.000Z';
const note = createNote(scope,'weak',id,at);
test('explicit observation is scoped and contains no free text or geolocation',()=>{
  assert.equal(note.source,'user_report');
  assert.equal(parseNote(note,other),null);
  assert.notEqual(scopeKey(scope),scopeKey(other));
  assert.equal(parseNote({...note,lat:59},scope),null);
  assert.throws(()=>createNote(scope,'weak',id,'2026-02-31T14:00:00.000Z'));
});
test('ack must match exact immutable payload and committed status',()=>{
  const ack = {status:'recorded',recordedAt:'2026-11-30T15:00:00.000Z',note};
  assert.equal(confirmsNote(ack,note),true);
  assert.equal(confirmsNote({...ack,status:'queued'},note),false);
  assert.equal(confirmsNote({...ack,note:{...note,observation:'none'}},note),false);
  assert.equal(confirmsNote({...ack,note:{...note,accountId:other.accountId}},note),false);
  assert.equal(confirmsNote({...ack,recordedAt:null},note),false);
  assert.equal(confirmsNote({status:'recorded',id},note),false);
});
test('retry preserves identity and payload',()=>{
  const recovered=parseNote(JSON.parse(JSON.stringify(note)),scope);
  assert.ok(recovered && sameNote(recovered,note));
  assert.ok(!sameNote({...note,observedAt:'2026-11-30T14:00:01.000Z'},note));
});
test('explicit age policy rejects future, expired and invalid policy',()=>{
  const time=Date.parse(at);
  assert.equal(canTransmit(note,time,60000),true);
  assert.equal(canTransmit(note,time+60000,60000),true);
  assert.equal(canTransmit(note,time+60001,60000),false);
  assert.equal(canTransmit(note,time-1,60000),false);
  assert.equal(canTransmit(note,time,0),false);
});
