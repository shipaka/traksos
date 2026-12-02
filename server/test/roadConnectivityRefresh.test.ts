import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
import {createRoadRefreshGate,matchesDisplayedPending} from '../../web/src/roadConnectivityRefresh.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
function deferred(){
  let resolve!:()=>void;
  let reject!:(error:Error)=>void;
  const promise=new Promise<void>((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
const tick=async()=>{await Promise.resolve();await Promise.resolve();};
test('displayed record comparison includes exact immutable note, not only ID',()=>{
  assert.equal(matchesDisplayedPending(note,{...note}),true);
  assert.equal(matchesDisplayedPending(note,{...note,observation:'none'}),false);
  assert.equal(matchesDisplayedPending(note,null),false);
  assert.equal(matchesDisplayedPending(null,note),false);
  assert.equal(matchesDisplayedPending(null,null),true);
});
test('refresh cannot race an explicit command and runs once when released',async()=>{
  let reads=0;
  const gate=createRoadRefreshGate(()=>true,async()=>{reads++;},()=>assert.fail('error'));
  const release=gate.begin();assert.ok(release);
  gate.wake();gate.wake();assert.equal(reads,0);assert.equal(gate.begin(),null);
  release();await tick();assert.equal(reads,1);
  release();await tick();assert.equal(reads,1);
  const next=gate.begin();assert.ok(next);next();gate.stop();
});
test('wake during a read schedules trailing refresh and rejects command',async()=>{
  const first=deferred(),second=deferred();
  let reads=0;
  const gate=createRoadRefreshGate(()=>true,()=>++reads===1?first.promise:second.promise,()=>assert.fail('error'));
  gate.wake();gate.wake();gate.wake();
  assert.equal(gate.begin(),null);assert.equal(reads,1);
  first.resolve();await tick();assert.equal(reads,2);assert.equal(gate.begin(),null);
  second.resolve();await tick();assert.equal(reads,2);
  const release=gate.begin();assert.ok(release);release();gate.stop();
});
test('unmounted generation never drains queued work after release',async()=>{
  let reads=0;
  const gate=createRoadRefreshGate(()=>true,async()=>{reads++;},()=>assert.fail('error'));
  const release=gate.begin();assert.ok(release);
  gate.wake();gate.stop();release();gate.wake();await tick();
  assert.equal(reads,0);assert.equal(gate.begin(),null);
});
test('late read failure is ignored after context changes',async()=>{
  const pending=deferred();let live=true,errors=0;
  const gate=createRoadRefreshGate(()=>live,()=>pending.promise,()=>errors++);
  gate.wake();live=false;pending.reject(Error('old context'));await tick();
  assert.equal(errors,0);assert.equal(gate.begin(),null);
});
test('current read failure reports unavailable but permits later recheck',async()=>{
  let reads=0,errors=0;
  const gate=createRoadRefreshGate(()=>true,async()=>{if(++reads===1)throw Error('unavailable');},()=>errors++);
  gate.wake();await tick();assert.equal(errors,1);
  gate.wake();await tick();assert.equal(reads,2);assert.equal(errors,1);
  gate.stop();
});
test('stale release cannot unlock another command',()=>{
  const gate=createRoadRefreshGate(()=>true,async()=>{},()=>assert.fail('error'));
  const first=gate.begin();assert.ok(first);first();
  const next=gate.begin();assert.ok(next);first();
  assert.equal(gate.begin(),null);next();gate.stop();
});
