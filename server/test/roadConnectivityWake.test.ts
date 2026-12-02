import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRoadWakeCheck,isRoadWake} from '../../web/src/roadConnectivityWake.ts';
function deferred(){
  let resolve!:()=>void;
  let reject!:(error:Error)=>void;
  const promise=new Promise<void>((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
const tick=async()=>{await Promise.resolve();await Promise.resolve();};

test('wake messages contain no session, account or order payload',()=>{
  assert.equal(isRoadWake('recheck'),true);
  for(const raw of [null,undefined,'revoked',true,1,{kind:'recheck'},{sessionTag:'x'},['recheck']])
    assert.equal(isRoadWake(raw),false);
});
test('successful durable check does not invalidate current context',async()=>{
  let reads=0,invalidated=0;
  const watcher=createRoadWakeCheck(async()=>{reads++;},()=>true,()=>{invalidated++;});
  watcher.wake();await tick();
  assert.equal(reads,1);assert.equal(invalidated,0);
  watcher.stop();
});
test('concurrent wakes are coalesced with one trailing check',async()=>{
  const first=deferred(),second=deferred();
  let reads=0;
  const watcher=createRoadWakeCheck(()=>{reads++;return reads===1?first.promise:second.promise;},()=>true,()=>assert.fail('unexpected invalidation'));
  watcher.wake();watcher.wake();watcher.wake();
  assert.equal(reads,1);
  first.resolve();await tick();assert.equal(reads,2);
  second.resolve();await tick();assert.equal(reads,2);
  watcher.stop();
});
test('durable revocation or unavailable storage invalidates once and stops',async()=>{
  let reads=0,invalidated=0;
  const watcher=createRoadWakeCheck(async()=>{reads++;throw Error('unavailable');},()=>true,()=>{invalidated++;});
  watcher.wake();watcher.wake();await tick();watcher.wake();await tick();
  assert.equal(reads,1);assert.equal(invalidated,1);
});
test('old check failure cannot invalidate a replacement context',async()=>{
  const pending=deferred();
  let current=true,invalidated=0;
  const watcher=createRoadWakeCheck(()=>pending.promise,()=>current,()=>{invalidated++;});
  watcher.wake();current=false;
  pending.reject(Error('old context'));await tick();
  assert.equal(invalidated,0);watcher.stop();
});
test('unmount stops queued check and late error',async()=>{
  const pending=deferred();
  let reads=0,invalidated=0;
  const watcher=createRoadWakeCheck(()=>{reads++;return pending.promise;},()=>true,()=>{invalidated++;});
  watcher.wake();watcher.wake();watcher.stop();
  pending.reject(Error('unmounted'));await tick();watcher.wake();
  assert.equal(reads,1);assert.equal(invalidated,0);
});
