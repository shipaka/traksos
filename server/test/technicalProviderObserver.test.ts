import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beginProviderObservation, observeProviderCall, type ProviderObserver } from '../src/services/technicalProviderObserver.ts';
import type { ProviderOperation, ProviderOutcome } from '../src/services/technicalProviderMetrics.ts';

function fixture(){
  const observations:{operation:ProviderOperation;outcome:ProviderOutcome}[]=[];
  const observer:ProviderObserver={begin(operation){return outcome=>{observations.push({operation,outcome});};}};
  return {observations,observer};
}
test('passive observer preserves successful result and invokes the operation exactly once',async()=>{
  const {observer,observations}=fixture();
  const result={status:'synthetic'};
  let calls=0;
  assert.equal(await observeProviderCall(observer,'payment_lookup',async()=>{calls++;return result;}),result);
  assert.equal(calls,1);
  assert.deepEqual(observations,[{operation:'payment_lookup',outcome:'completed'}]);
});
test('original failure is preserved and classification distinguishes explicit timeout from ambiguity',async()=>{
  const {observer,observations}=fixture();
  const failures=[new Error('synthetic'),Object.assign(new Error('synthetic timeout'),{name:'TimeoutError'}),
    Object.assign(new Error('synthetic abort'),{name:'AbortError'})];
  for(const failure of failures){
    await assert.rejects(observeProviderCall(observer,'sms_send',async()=>{throw failure;}),error=>error===failure);
  }
  assert.deepEqual(observations.map(r=>r.outcome),['ambiguous','timeout','ambiguous']);
});
test('explicit refusal and no-recipient classification record only once',async()=>{
  const {observer,observations}=fixture();
  const failure=new Error('synthetic refusal');
  await assert.rejects(observeProviderCall(observer,'sms_send',async()=>{throw failure;},()=> 'rejected'),error=>error===failure);
  const finish=beginProviderObservation(observer,'push_batch');
  finish('no_recipient');finish('completed');
  assert.deepEqual(observations,[{operation:'sms_send',outcome:'rejected'},{operation:'push_batch',outcome:'no_recipient'}]);
});
test('monitoring failures cannot replace an existing operation result or exception',async()=>{
  const initial:ProviderObserver={begin(){throw new Error('monitor unavailable');}};
  const final:ProviderObserver={begin(){return ()=>{throw new Error('monitor unavailable');};}};
  const failure=new Error('original');
  let calls=0;
  for(const observer of [initial,final,undefined]){
    assert.equal(await observeProviderCall(observer,'refund_lookup',async()=>{calls++;return 17;}),17);
    await assert.rejects(observeProviderCall(observer,'refund_lookup',async()=>{calls++;throw failure;},
      ()=>{throw new Error('classifier unavailable');}),error=>error===failure);
  }
  assert.equal(calls,6);
});

test('contradictory failure classifications cannot hide a thrown provider call',async()=>{
  const {observer,observations}=fixture();
  const failure=new Error('original failure');
  let calls=0;
  for(const outcome of ['completed','no_recipient','unexpected',undefined,'rejected','timeout','ambiguous']){
    await assert.rejects(observeProviderCall(observer,'payment_lookup',async()=>{
      calls++;throw failure;
    },()=>outcome as ProviderOutcome),error=>error===failure);
  }
  assert.equal(calls,7);
  assert.deepEqual(observations.map(r=>r.outcome),
    ['ambiguous','ambiguous','ambiguous','ambiguous','rejected','timeout','ambiguous']);
  beginProviderObservation(observer,'push_batch')('no_recipient');
  assert.equal(observations.at(-1)?.outcome,'no_recipient');
});
