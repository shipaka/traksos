import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
import {decodeRoadCapability,syncRoadNote} from '../../web/src/roadConnectivitySync.ts';
const note=createNote({accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'},'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
const cap={enabled:true,maxAgeMs:60000};
const ack={status:'recorded',recordedAt:note.observedAt,note};
const now=()=>Date.parse(note.observedAt);
test('recover exact receipt even when new writes are disabled or expired',async()=>{
  assert.equal(await syncRoadNote(note,{...cap,enabled:false},async()=>ack,async()=>assert.fail('write'),()=>true,()=>now()+90000),ack);
});
test('only explicit absent receipt permits one exact send within policy',async()=>{
  let writes=0;
  assert.equal(await syncRoadNote(note,cap,async()=>({status:'not_recorded'}),async()=>{writes++;return ack;},()=>true,now),ack);
  assert.equal(writes,1);
  await assert.rejects(syncRoadNote(note,cap,async()=>({status:'unknown'}),async()=>assert.fail('write'),()=>true,now));
  await assert.rejects(syncRoadNote(note,cap,async()=>({status:'not_recorded'}),async()=>assert.fail('write'),()=>true,()=>now()+60001));
});
test('session revocation during lookup prevents any write; malformed capability fails closed',async()=>{
  let current=true;
  await assert.rejects(syncRoadNote(note,cap,async()=>{current=false;return {status:'not_recorded'};},async()=>assert.fail('write'),()=>current,now));
  assert.equal(decodeRoadCapability({enabled:true,maxAgeMs:0}),null);
  assert.deepEqual(decodeRoadCapability(cap),cap);
});
