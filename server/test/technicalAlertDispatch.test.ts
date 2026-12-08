import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { TechnicalAlertDispatch, type DispatchOptions, type TechnicalNoticeEnvelope } from '../src/services/technicalAlertDispatch.ts';
import type { TechnicalAlertDelivery, DeliveryOutcome } from '../src/services/technicalAlertDelivery.ts';

const channelId = randomUUID(), seriesId = randomUUID();
const options: DispatchOptions = {channelId,notBeforeMs:1000,batchLimit:2,leaseMs:30000,sendTimeoutMs:100};
type Claim = NonNullable<Awaited<ReturnType<TechnicalAlertDelivery['claim']>>>;
function harness(count=3) {
  const claims: Claim[] = Array.from({length:count},(_,i)=>({channelId,seriesId,sequence:i+1,
    attemptToken:randomUUID(),leaseUntil:new Date(),metric:'process_cpu_one_core_percent',kind:'opened',
    severity:'critical',atMs:1000+i}));
  const finished: [string,DeliveryOutcome][] = [];
  let ack = true, failClaim = false;
  const queue = {
    async expire(limit:number) {assert.equal(limit,2);return 0;},
    async enqueue(id:string,start:number,limit:number) {assert.equal(id,channelId);assert.equal(start,1000);assert.equal(limit,2);return 0;},
    async claim(id:string,lease:number,notBeforeMs?:number) {
      assert.equal(id,channelId);assert.equal(lease,30000);assert.equal(notBeforeMs,1000);
      if(failClaim) throw new Error('private queue error');
      return claims.shift()??null;
    },
    async finish(token:string,outcome:DeliveryOutcome) {finished.push([token,outcome]);return ack;}
  };
  return {queue,claims,finished,setAck(v:boolean){ack=v;},setFailClaim(v:boolean){failClaim=v;}};
}
test('bounded dispatch uses stable notice identity without exposing attempt tokens',async()=>{
  const h=harness(), sent:TechnicalNoticeEnvelope[]=[];
  const dispatch=new TechnicalAlertDispatch(h.queue,async n=>{sent.push(n);return n.sequence===1?'accepted':'rejected';},options);
  assert.deepEqual(await dispatch.runOnce(),{state:'budget_reached',accepted:1,rejected:1,unknown:0});
  assert.equal(sent.length,2);
  assert.equal(sent[0]?.idempotencyKey,[channelId,seriesId,1].join(':'));
  assert.equal('attemptToken' in sent[0]!,false);
  assert.deepEqual(h.finished.map(x=>x[1]),['accepted','rejected']);
  assert.deepEqual(await dispatch.runOnce(),{state:'complete',accepted:0,rejected:1,unknown:0});
});
test('transport exception is an unknown outcome, not automatic resend',async()=>{
  const h=harness(1);let calls=0;
  const dispatch=new TechnicalAlertDispatch(h.queue,async()=>{calls++;throw new Error('private transport error');},options);
  assert.deepEqual(await dispatch.runOnce(),{state:'complete',accepted:0,rejected:0,unknown:1});
  assert.equal(calls,1);
  assert.equal(h.finished[0]?.[1],'unknown');
});
test('reporting timeout retains actual transport slot and prevents overlapping work',async()=>{
  const h=harness();let resolve!:(o:DeliveryOutcome)=>void;
  const pending=new Promise<DeliveryOutcome>(r=>{resolve=r;});
  let calls=0;
  const dispatch=new TechnicalAlertDispatch(h.queue,async()=>{calls++;return calls===1?pending:'accepted';},{...options,sendTimeoutMs:10});
  const first=dispatch.runOnce();
  assert.equal((await dispatch.runOnce()).state,'busy');
  assert.deepEqual(await first,{state:'transport_timeout',accepted:0,rejected:0,unknown:1});
  assert.equal(dispatch.inFlight,true);
  assert.equal((await dispatch.runOnce()).state,'busy');
  assert.equal(calls,1);
  resolve('accepted');
  await new Promise<void>(r=>setImmediate(r));
  assert.equal(dispatch.inFlight,false);
  assert.deepEqual(await dispatch.runOnce(),{state:'budget_reached',accepted:2,rejected:0,unknown:0});
  assert.deepEqual(h.finished.map(x=>x[1]),['unknown','accepted','accepted']);
});
test('failed acknowledgement stops cycle and never reports uncommitted acceptance',async()=>{
  const h=harness();h.setAck(false);
  let calls=0;
  const dispatch=new TechnicalAlertDispatch(h.queue,async()=>{calls++;return 'accepted';},options);
  assert.deepEqual(await dispatch.runOnce(),{state:'ack_unknown',accepted:0,rejected:0,unknown:1});
  assert.equal(calls,1);
  assert.equal(h.claims.length,2);
});
test('queue unavailable causes no transport call, and invalid timeout policy is rejected',async()=>{
  const h=harness();h.setFailClaim(true);
  let calls=0;
  const dispatch=new TechnicalAlertDispatch(h.queue,async()=>{calls++;return 'accepted';},options);
  assert.deepEqual(await dispatch.runOnce(),{state:'queue_unavailable',accepted:0,rejected:0,unknown:0});
  assert.equal(calls,0);
  assert.throws(()=>new TechnicalAlertDispatch(h.queue,async()=> 'accepted',{...options,sendTimeoutMs:30000}),RangeError);
  assert.throws(()=>new TechnicalAlertDispatch(h.queue,async()=> 'accepted',{...options,batchLimit:0}),RangeError);
});
