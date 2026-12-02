import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {createFleetLeaseReminderWorker,createLeaseReminderWorkerLoop} from '../src/services/fleetLeaseReminderWorker.ts';
import type {LeaseReminderQueueRun} from '../src/services/fleetLeaseReminderQueue.ts';

const policy={intervalMs:1000,failureDelayMs:5000,maxTickMs:3000,admissionLimit:10,maxJobs:2};
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
function fixture(){
  let now=100,enabled=true,admit=1,admissions=0,calls=0;
  let allowed:()=>boolean=()=>false;
  const jobs:LeaseReminderQueueRun[]=[];
  const timers:{fn:()=>void;delay:number;cancelled:boolean}[]=[];
  let pending:ReturnType<typeof deferred<LeaseReminderQueueRun>>|null=null;
  const loop=createLeaseReminderWorkerLoop(g=>{
    allowed=g;
    return {
      async admit(n){++admissions;assert.equal(n,10);assert.equal(g(),true);return admit;},
      async runOne(){++calls;assert.equal(g(),true);return pending?pending.promise:jobs.shift()??{status:'idle'};}
    };
  },()=>enabled,policy,{now:()=>now,schedule(fn,delay){
    const t={fn,delay,cancelled:false};timers.push(t);return ()=>{t.cancelled=true;};
  }});
  async function flush(){for(let i=0;i<20;i++)await Promise.resolve();}
  const fire=async()=>{const t=timers.at(-1)!;assert.equal(t.cancelled,false);t.fn();await flush();};
  return {loop,fire,flush,timers,jobs,allowed:()=>allowed(),calls:()=>calls,admissions:()=>admissions,
    advance:(ms:number)=>{now+=ms;},disable:()=>{enabled=false;},failAdmission:()=>{admit=-1;},
    hold:()=>{const d=deferred<LeaseReminderQueueRun>();pending=d;return d;}};
}
test('default-off composition performs no work and loop requires explicit start',()=>{
  assert.equal(createFleetLeaseReminderWorker({driver:'sqlite'} as unknown as Db),null);
  const m=fixture();assert.equal(m.timers.length,0);assert.equal(m.admissions(),0);
  assert.equal(m.loop.start(),true);assert.equal(m.loop.start(),false);
  assert.equal(m.timers.length,1);void m.loop.stop();assert.equal(m.timers[0]?.cancelled,true);
});
test('bounded tick and aggregate counts, schedules only after completion',async()=>{
  const m=fixture();
  m.jobs.push({status:'done',batch:{status:'complete',examined:1,stored:1,duplicate:0,stale:0,unavailable:0,more:false}},
    {status:'deferred'});
  m.loop.start();await m.fire();
  assert.equal(m.calls(),2);assert.equal(m.admissions(),1);
  assert.deepEqual(m.loop.status().last,{status:'partial',admitted:1,examined:2,done:1,deferred:1,
    exhausted:0,lost:0,unavailable:0,stored:1});
  assert.equal(m.timers.at(-1)?.delay,1000);await m.loop.stop();
});
test('stop closes delivery gate immediately, pending tick drains without overlap or restart',async()=>{
  const m=fixture(),d=m.hold();m.loop.start();await m.fire();
  assert.equal(m.loop.status().busy,true);assert.equal(m.allowed(),true);
  const drain=m.loop.stop();assert.equal(m.allowed(),false);assert.equal(m.loop.start(),false);
  assert.equal(m.timers.length,1);d.resolve({status:'deferred'});await drain;
  assert.equal(m.loop.status().busy,false);assert.equal(m.timers.length,1);
  assert.equal(m.loop.start(),true);await m.loop.stop();
});
test('elapsed budget closes the shared gate and prevents additional jobs',async()=>{
  const m=fixture(),d=m.hold();m.loop.start();await m.fire();
  m.advance(3000);assert.equal(m.allowed(),false);d.resolve({status:'done'});await m.flush();
  assert.equal(m.calls(),1);assert.equal(m.loop.status().last?.status,'partial');await m.loop.stop();
});
test('live policy closure stops scheduling without automatic restart',async()=>{
  const m=fixture(),d=m.hold();m.loop.start();await m.fire();m.disable();
  assert.equal(m.allowed(),false);d.resolve({status:'disabled'});await m.flush();
  assert.equal(m.loop.status().running,false);assert.equal(m.timers.length,1);
  assert.equal(m.loop.start(),false);
});
test('admission or job failure backs off; idle is not a failure',async()=>{
  const a=fixture();a.failAdmission();a.loop.start();await a.fire();
  assert.equal(a.calls(),0);assert.equal(a.loop.status().last?.status,'unavailable');
  assert.equal(a.timers.at(-1)?.delay,5000);await a.loop.stop();
  const b=fixture();b.jobs.push({status:'lost'});b.loop.start();await b.fire();
  assert.equal(b.calls(),1);assert.equal(b.timers.at(-1)?.delay,5000);await b.loop.stop();
  const c=fixture();c.loop.start();await c.fire();
  assert.equal(c.loop.status().last?.status,'complete');assert.equal(c.timers.at(-1)?.delay,1000);await c.loop.stop();
});
test('cancelled callback from an old scheduler generation cannot run work',async()=>{
  const m=fixture();m.loop.start();const stale=m.timers[0]!;
  await m.loop.stop();m.loop.start();stale.fn();await m.flush();
  assert.equal(m.admissions(),0);await m.fire();assert.equal(m.admissions(),1);await m.loop.stop();
});
