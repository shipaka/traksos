import {test} from 'node:test';
import assert from 'node:assert/strict';
import {withRoadNetworkBudget,RoadNetworkError} from '../../web/src/roadConnectivityNetworkBudget.ts';
const signal=()=>new AbortController().signal;
const error=(cause:string,unknown:boolean)=>(e:unknown)=>e instanceof RoadNetworkError&&e.causeKind===cause&&e.outcomeUnknown===unknown;
function deferred(){
  let resolve!:()=>void;
  const promise=new Promise<void>(yes=>{resolve=yes;});
  return {promise,resolve};
}
test('successful read and exact single write return the result',async()=>{
  const calls:string[]=[];
  assert.equal(await withRoadNetworkBudget(signal(),()=>true,async g=>{
    await g.read(async()=>{calls.push('receipt');});
    await g.read(async()=>{calls.push('policy');});
    return g.write(async()=>{calls.push('write');return 42;});
  }),42);
  assert.deepEqual(calls,['receipt','policy','write']);
});
test('timeout before write aborts transport and denies late continuation',async()=>{
  const late=deferred(),finished=deferred();let writes=0,child:AbortSignal|undefined;
  const work=withRoadNetworkBudget(signal(),()=>true,async g=>{
    try{await g.read(async s=>{child=s;await late.promise;});await g.write(async()=>{writes++;});}
    finally{finished.resolve();}
  },5);
  await assert.rejects(work,error('timeout',false));
  assert.equal(child?.aborted,true);
  late.resolve();await finished.promise;assert.equal(writes,0);
});
test('timeout after starting POST is uncertain even if transport ignores abort',async()=>{
  const late=deferred(),finished=deferred();let child:AbortSignal|undefined;
  const work=withRoadNetworkBudget(signal(),()=>true,async g=>{
    try{return await g.write(async s=>{child=s;await late.promise;return 'late ack';});}
    finally{finished.resolve();}
  },5);
  await assert.rejects(work,error('timeout',true));
  assert.equal(child?.aborted,true);late.resolve();await finished.promise;
});
test('pre-aborted parent starts no network requests',async()=>{
  const parent=new AbortController();parent.abort();
  await assert.rejects(withRoadNetworkBudget(parent.signal,()=>true,async()=>assert.fail('work')),error('cancelled',false));
});
test('parent abort while write is pending reports uncertain and aborts child',async()=>{
  const parent=new AbortController(),started=deferred(),late=deferred(),finished=deferred();let child:AbortSignal|undefined;
  const work=withRoadNetworkBudget(parent.signal,()=>true,async g=>{
    try{await g.write(async s=>{child=s;started.resolve();await late.promise;});}finally{finished.resolve();}
  });
  await started.promise;parent.abort();await assert.rejects(work,error('cancelled',true));
  assert.equal(child?.aborted,true);late.resolve();await finished.promise;
});
test('lost authority during read prevents subsequent POST',async()=>{
  let live=true;
  await assert.rejects(withRoadNetworkBudget(signal(),()=>live,async g=>{
    await g.read(async()=>{live=false;});await g.write(async()=>assert.fail('POST'));
  }),error('cancelled',false));
});
test('read and write failures are classified separately',async()=>{
  await assert.rejects(withRoadNetworkBudget(signal(),()=>true,g=>g.read(async()=>{throw Error('offline');})),error('failed',false));
  await assert.rejects(withRoadNetworkBudget(signal(),()=>true,g=>g.write(async()=>{throw Error('offline');})),error('failed',true));
});
test('second write denied and finished guard cannot start another request',async()=>{
  await assert.rejects(withRoadNetworkBudget(signal(),()=>true,async g=>{
    await g.write(async()=>{});await g.write(async()=>assert.fail('second POST'));
  }),error('failed',true));
  const guard=await withRoadNetworkBudget(signal(),()=>true,async g=>g);
  await assert.rejects(guard.read(async()=>assert.fail('late GET')),error('cancelled',false));
});
