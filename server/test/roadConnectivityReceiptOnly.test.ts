import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
import {resolveRoadReceipt} from '../../web/src/roadConnectivitySync.ts';
const note=createNote({accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'},'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
const cap={enabled:true,maxAgeMs:60000};
const ack={status:'recorded',recordedAt:note.observedAt,note};
const now=()=>Date.parse(note.observedAt);
const missing=async()=>({status:'not_recorded'});
const forbidden=async()=>assert.fail('unexpected request');
test('receipt-only recovers exact ACK without policy or write, even when expired',async()=>{
  assert.deepEqual(await resolveRoadReceipt(note,'receipt_only',async()=>ack,forbidden,forbidden,()=>true,()=>now()+90000),{kind:'recorded',receipt:ack});
});
test('receipt-only missing is explicitly unconfirmed, never write or permanent absence',async()=>{
  assert.deepEqual(await resolveRoadReceipt(note,'receipt_only',missing,forbidden,forbidden,()=>true,now),{kind:'not_confirmed',reason:'receipt_only'});
});
test('current server policy disabled or malformed prevents POST',async()=>{
  for(const policy of [{...cap,enabled:false},null,{enabled:true,maxAgeMs:0}]){
    assert.deepEqual(await resolveRoadReceipt(note,'receipt_then_write',missing,async()=>policy,forbidden,()=>true,now),{kind:'not_confirmed',reason:'policy'});
  }
});
test('current age is evaluated after policy fetch including expiry and future clock',async()=>{
  for(const time of [now()+60001,now()-1]){
    assert.deepEqual(await resolveRoadReceipt(note,'receipt_then_write',missing,async()=>cap,forbidden,()=>true,()=>time),{kind:'not_confirmed',reason:'expired_or_future'});
  }
});
test('valid receipt-first policy path sends exactly once and accepts only exact ACK',async()=>{
  const calls:string[]=[];
  const result=await resolveRoadReceipt(note,'receipt_then_write',async()=>{calls.push('receipt');return {status:'not_recorded'};},async()=>{calls.push('policy');return cap;},async()=>{calls.push('write');return ack;},()=>true,now);
  assert.deepEqual(calls,['receipt','policy','write']);
  assert.deepEqual(result,{kind:'recorded',receipt:ack});
  await assert.rejects(resolveRoadReceipt(note,'receipt_then_write',missing,async()=>cap,async()=>({...ack,note:{...note,observation:'none'}}),()=>true,now),/Unconfirmed receipt/);
});
test('session revocation during refreshed policy prevents write',async()=>{
  let live=true;
  await assert.rejects(resolveRoadReceipt(note,'receipt_then_write',missing,async()=>{live=false;return cap;},forbidden,()=>live,now),/Session changed/);
});
test('malformed missing status, mismatched receipt and lost session never authorize write',async()=>{
  for(const prior of [{status:'not_recorded',extra:true},{...ack,note:{...note,observation:'none'}},null]){
    await assert.rejects(resolveRoadReceipt(note,'receipt_then_write',async()=>prior,forbidden,forbidden,()=>true,now),/Unconfirmed receipt/);
  }
  let live=true;
  await assert.rejects(resolveRoadReceipt(note,'receipt_only',async()=>{live=false;return ack;},forbidden,forbidden,()=>live,now),/Session changed/);
});
