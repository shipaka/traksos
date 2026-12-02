import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {createFleetLeaseReminderHost,createLeaseReminderHostLifecycle} from '../src/services/fleetLeaseReminderHost.ts';

function deferred<T>(){
  let resolve!:(v:T)=>void;
  const promise=new Promise<T>(r=>{resolve=r;});
  return {promise,resolve};
}
function fixture(){
  let ready=true,starts=0,stops=0,running=false,busy=false,startOK=true,stopOK=true;
  let preflight=async()=>true,waitStop=async()=>{};
  let allowed=()=>false;
  const host=createLeaseReminderHostLifecycle(g=>{
    allowed=g;
    return {
      start(){++starts;assert.equal(allowed(),true);running=startOK;return startOK;},
      async stop(){++stops;assert.equal(allowed(),false);await waitStop();
        if(!stopOK)throw Error('private database details');
        running=false;busy=false;
      },
      status(){return {running,busy,last:null};}
    };
  },{preflight:()=>preflight(),stillReady:()=>ready});
  return {host,allowed:()=>allowed(),counts:()=>({starts,stops}),deny:()=>{ready=false;},
    permit:()=>{ready=true;},setPreflight:(f:()=>Promise<boolean>)=>{preflight=f;},
    waitStop:(f:()=>Promise<void>)=>{waitStop=f;},failStart:()=>{startOK=false;},
    failStop:()=>{stopOK=false;},setBusy:()=>{busy=true;},externalStop:()=>{running=false;}};
}
test('host is disabled without explicit enablement',()=>{
  const db={driver:'pg'} as Db;
  assert.equal(createFleetLeaseReminderHost(db),null);
  assert.throws(()=>createFleetLeaseReminderHost(db,{enabled:true} as never));
});
test('start is explicit and startup readiness is checked twice',async()=>{
  const f=fixture();assert.deepEqual(f.counts(),{starts:0,stops:0});
  f.setPreflight(async()=>{f.deny();return true;});
  assert.equal(await f.host.start(),false);
  assert.equal(f.counts().starts,0);
  f.permit();f.setPreflight(async()=>true);
  assert.equal(await f.host.start(),true);
  assert.equal(f.allowed(),true);
  f.deny();assert.equal(f.allowed(),false);
  f.externalStop();assert.equal(f.host.status().workerRunning,false);
  assert.equal(await f.host.start(),false);
  await f.host.shutdown();
});
test('concurrent admission is single flight and denied preflight can be retried',async()=>{
  const f=fixture(),p=deferred<boolean>();
  f.setPreflight(()=>p.promise);
  const first=f.host.start();assert.equal(await f.host.start(),false);
  p.resolve(false);assert.equal(await first,false);
  f.setPreflight(async()=>true);assert.equal(await f.host.start(),true);
  assert.equal(f.counts().starts,1);
  await f.host.shutdown();
});
test('shutdown during preflight fences startup and awaits outstanding admission',async()=>{
  const f=fixture(),p=deferred<boolean>(),entered=deferred<void>();
  f.setPreflight(()=>{entered.resolve();return p.promise;});
  const first=f.host.start();await entered.promise;
  const stop=f.host.shutdown();
  assert.equal(f.host.shutdown(),stop);
  assert.equal(f.allowed(),false);
  assert.equal(f.host.status().state,'stopping');
  p.resolve(true);assert.equal(await first,false);await stop;
  assert.deepEqual(f.counts(),{starts:0,stops:1});
  assert.equal(f.host.status().state,'stopped');
  assert.equal(await f.host.start(),false);
});
test('shutdown closes delivery gate synchronously and waits for worker drain',async()=>{
  const f=fixture(),p=deferred<void>();
  assert.equal(await f.host.start(),true);f.setBusy();
  f.waitStop(()=>p.promise);
  const stop=f.host.shutdown();
  assert.equal(f.allowed(),false);
  assert.equal(f.host.status().workerBusy,true);
  assert.equal(f.host.status().state,'stopping');
  p.resolve();await stop;
  assert.deepEqual(f.host.status(),{state:'stopped',closed:true,workerRunning:false,workerBusy:false});
  assert.equal(await f.host.start(),false);
});
test('uncertain worker start is not retried; shutdown still drains',async()=>{
  const f=fixture();f.failStart();
  assert.equal(await f.host.start(),false);assert.equal(f.host.status().state,'failed');
  assert.equal(f.allowed(),false);assert.equal(await f.host.start(),false);
  await f.host.shutdown();assert.equal(f.counts().stops,1);
});
test('drain failure is not reported as stopped or automatically retried',async()=>{
  const f=fixture();await f.host.start();f.failStop();
  const stop=f.host.shutdown();
  await assert.rejects(stop,/lease reminder host drain failed/);
  assert.equal(f.host.status().state,'failed');assert.equal(f.allowed(),false);
  assert.equal(f.host.shutdown(),stop);assert.equal(await f.host.start(),false);
  assert.equal(f.counts().stops,1);
});
