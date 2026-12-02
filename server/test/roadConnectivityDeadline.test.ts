import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boundedRoadOperation,RoadDeadlineError,type RoadDeadlineGuard} from '../../web/src/roadConnectivityDeadline.ts';
function deferred<T>(){
  let resolve!:(value:T)=>void;
  let reject!:(error:Error)=>void;
  const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
const tick=async()=>{await Promise.resolve();await Promise.resolve();};

test('completed work settles once and detaches cancellation',async()=>{
  const controller=new AbortController();
  let cancelled=0,guard!:RoadDeadlineGuard;
  assert.equal(await boundedRoadOperation('read',1000,g=>{
    guard=g;g.onCancel(()=>cancelled++);return Promise.resolve(7);
  },controller.signal),7);
  controller.abort();
  assert.equal(cancelled,0);assert.equal(guard.active(),false);
});
test('write timeout is uncertain and calls best effort cancellation once',async()=>{
  let cancelled=0,guard!:RoadDeadlineGuard;
  const result=boundedRoadOperation('write',5,g=>{
    guard=g;g.onCancel(()=>cancelled++);return new Promise<number>(()=>{});
  });
  await assert.rejects(result,error=>error instanceof RoadDeadlineError&&
    error.causeKind==='timeout'&&error.outcomeUnknown);
  assert.equal(cancelled,1);assert.equal(guard.active(),false);
});
test('late open result can be closed and cannot replace timeout',async()=>{
  const pending=deferred<number>();
  let closed=0;
  const result=boundedRoadOperation('open',5,g=>pending.promise.then(v=>{
    if(!g.active())closed++;
    return v;
  }));
  await assert.rejects(result,error=>error instanceof RoadDeadlineError&&!error.outcomeUnknown);
  pending.resolve(1);await tick();assert.equal(closed,1);
});
test('explicit abort prevents late crypto result and late rejection leaks',async()=>{
  const controller=new AbortController(),pending=deferred<number>();
  let active!:()=>boolean;
  const result=boundedRoadOperation('crypto',1000,g=>{active=g.active;return pending.promise;},controller.signal);
  controller.abort();
  await assert.rejects(result,error=>error instanceof RoadDeadlineError&&error.causeKind==='cancelled');
  pending.reject(Error('late crypto error'));await tick();assert.equal(active(),false);
});
test('already aborted signal never starts work',async()=>{
  const controller=new AbortController();controller.abort();
  let calls=0;
  await assert.rejects(boundedRoadOperation('write',1000,async()=>++calls,controller.signal),
    error=>error instanceof RoadDeadlineError&&error.causeKind==='cancelled');
  assert.equal(calls,0);
});
test('synchronous work failure and invalid timeout do not become success',async()=>{
  await assert.rejects(boundedRoadOperation('read',1000,()=>{throw Error('storage error');}),/storage error/);
  await assert.rejects(boundedRoadOperation('read',0,async()=>1),/Invalid local deadline/);
});
test('cancellation handler failure does not hide timeout',async()=>{
  const result=boundedRoadOperation('write',5,g=>{
    g.onCancel(()=>{throw Error('already committed');});
    return new Promise<void>(()=>{});
  });
  await assert.rejects(result,error=>error instanceof RoadDeadlineError&&error.outcomeUnknown);
});
