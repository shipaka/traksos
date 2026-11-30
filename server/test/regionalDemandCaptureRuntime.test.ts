import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRegionalDemandCaptureRuntime} from '../src/services/regionalDemandCaptureRuntime.ts';

const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const completed={status:'completed' as const,scopes:[]};

test('regional runtime is inert until explicit production start',async()=>{
  let calls=0;
  const registry={captureTick:async()=>{calls++;return completed;}};
  for(const [enabled,environment] of [[false,'production'],[true,'sandbox'],[true,'unknown']] as const){
    const runtime=createRegionalDemandCaptureRuntime({enabled,environment,intervalMs:0,registry});
    assert.equal(runtime.start(),false);
    await runtime.stop();
    assert.equal(runtime.state(),'stopped');
  }
  assert.equal(calls,0);
  for(const intervalMs of [0,999,1.5,NaN,Infinity,3600001]){
    assert.throws(()=>createRegionalDemandCaptureRuntime({enabled:true,environment:'production',intervalMs,registry}));
  }
  const idle=createRegionalDemandCaptureRuntime({enabled:true,environment:'production',intervalMs:1000,registry});
  await idle.stop();
  assert.equal(idle.start(),false);
  assert.equal(calls,0);
});

test('regional runtime drains actual capture once and cannot restart after shutdown',async()=>{
  let calls=0,release!:()=>void;
  const blocked=new Promise<void>(resolve=>{release=resolve;});
  const observations:unknown[]=[];
  const runtime=createRegionalDemandCaptureRuntime({enabled:true,environment:'production',intervalMs:1000,
    registry:{captureTick:async()=>{calls++;await blocked;return {status:'completed',scopes:[
      {scopeId:'private-a',status:'failed'},{scopeId:'private-b',status:'captured'}]};}},
    onOutcome:o=>observations.push(o)});
  assert.equal(calls,0);
  assert.equal(runtime.start(),true);
  assert.equal(runtime.start(),false);
  await flush();
  assert.equal(calls,1);
  let drained=false;
  const first=runtime.stop().then(()=>{drained=true;});
  const second=runtime.stop();
  await flush();
  assert.equal(runtime.state(),'stopping');
  assert.equal(drained,false);
  release();
  await Promise.all([first,second]);
  assert.equal(runtime.state(),'stopped');
  assert.equal(runtime.start(),false);
  assert.deepEqual(observations,[{status:'completed',failedScopes:1}]);
  assert.equal(calls,1);
});

test('regional runtime sanitizes rejected ticks and isolates observer failure',async()=>{
  const observations:unknown[]=[];
  const runtime=createRegionalDemandCaptureRuntime({enabled:true,environment:'production',intervalMs:1000,
    registry:{captureTick:async()=>{throw Error('private connection details');}},
    onOutcome:o=>{observations.push(o);throw Error('logger failed');}});
  try{
    assert.equal(runtime.start(),true);
    await flush();
    assert.deepEqual(observations,[{status:'failed',failedScopes:null}]);
    assert.equal(runtime.state(),'running');
  }finally{await runtime.stop();}
  assert.equal(runtime.state(),'stopped');
});

test('immediate stop cancels capture before its first microtask',async()=>{
  let calls=0;
  const runtime=createRegionalDemandCaptureRuntime({enabled:true,environment:'production',intervalMs:1000,
    registry:{captureTick:async()=>{calls++;return completed;}}});
  runtime.start();
  await runtime.stop();
  assert.equal(calls,0);
});
