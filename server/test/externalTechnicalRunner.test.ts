import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExternalTechnicalRunner, type ExternalSchedule } from '../src/ops/externalTechnicalRunner.ts';
import { ExternalTechnicalStateStore } from '../src/ops/externalTechnicalState.ts';
import type { ExternalObservation } from '../src/ops/externalTechnicalProbe.ts';

const target='https://monitor-target.example';
const options={intervalMs:1000,maxObservationAgeMs:2000,policy:{failureCount:2,recoveryCount:2,maxGapMs:2000}};
const observation=(atMs:number,healthy=true):ExternalObservation=>({atMs,web:'available',
  api:healthy?'available':'timeout',database:healthy?'available':'unknown'});
async function fixture(work:(store:ExternalTechnicalStateStore)=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'traksos-watchdog-runner-'));
  try{await work(new ExternalTechnicalStateStore(dir,target));}
  finally{await rm(dir,{recursive:true,force:true});}
}
test('runner fails closed before probe when persisted state is absent',async()=>{
  await fixture(async store=>{
    let calls=0;
    const runner=new ExternalTechnicalRunner(store,async()=>{calls++;return observation(1000);},options,()=>1000);
    assert.equal(await runner.runOnce(),'state_unavailable');
    assert.equal(calls,0);
    assert.equal((await runner.status()).freshness,'unknown');
    await store.initialize();
    assert.equal(await runner.runOnce(),'recorded');
    assert.equal(calls,1);
  });
});
test('freshness ages independently of last known target alarm; invalid observations do not overwrite',async()=>{
  await fixture(async store=>{
    await store.initialize();
    let now=1000,next=observation(1000,false);
    const runner=new ExternalTechnicalRunner(store,async()=>next,options,()=>now);
    assert.equal(await runner.runOnce(),'recorded');
    now=2000;next=observation(2000,false);
    assert.equal(await runner.runOnce(),'recorded');
    assert.equal((await runner.status()).lastKnownAlarm,true);
    assert.equal((await runner.status()).freshness,'fresh');
    now=5000;
    assert.equal((await runner.status()).freshness,'stale');
    assert.equal((await runner.status()).lastKnownAlarm,true);
    next=observation(6000);
    assert.equal(await runner.runOnce(),'invalid_observation');
    next=observation(2000);
    assert.equal(await runner.runOnce(),'invalid_observation');
    assert.equal((await store.snapshot()).intents.length,1);
  });
});
test('local probe exception is not a fabricated external outage',async()=>{
  await fixture(async store=>{
    await store.initialize();
    const runner=new ExternalTechnicalRunner(store,async()=>{throw new Error('private local failure');},options,()=>1000);
    assert.equal(await runner.runOnce(),'probe_failed');
    assert.equal((await store.snapshot()).state.lastAtMs,null);
    assert.equal((await runner.status()).freshness,'unknown');
  });
});
test('periodic loop schedules after completion and stop drains an actual pending probe',async()=>{
  await fixture(async store=>{
    await store.initialize();
    const jobs:{callback:()=>void;delay:number;cancelled:boolean}[]=[];
    const schedule:ExternalSchedule=(callback,delay)=>{
      const job={callback,delay,cancelled:false};jobs.push(job);
      return ()=>{job.cancelled=true;};
    };
    let resolve!:(o:ExternalObservation)=>void,started!:()=>void;
    const probeStarted=new Promise<void>(r=>{started=r;});
    const pending=new Promise<ExternalObservation>(r=>{resolve=r;});
    const runner=new ExternalTechnicalRunner(store,()=>{started();return pending;},options,()=>1000,schedule);
    assert.equal(runner.start(),true);
    assert.equal(runner.start(),false);
    assert.equal(jobs[0]?.delay,0);
    jobs[0]!.callback();
    await probeStarted;
    assert.equal(await runner.runOnce(),'busy');
    assert.equal(jobs.length,1);
    const stopped=runner.stop();
    assert.equal(runner.start(),false);
    resolve(observation(1000));
    await stopped;
    assert.equal(jobs.length,1);
    assert.equal((await store.snapshot()).state.lastAtMs,1000);
    assert.equal(runner.start(),true);
    await runner.stop();
    assert.equal(jobs[1]?.cancelled,true);
  });
});
test('invalid runner configuration and failed timer registration do not report running',async()=>{
  await fixture(async store=>{
    const probe=async()=>observation(1000);
    assert.throws(()=>new ExternalTechnicalRunner(store,probe,{...options,intervalMs:0}),RangeError);
    const runner=new ExternalTechnicalRunner(store,probe,options,()=>1000,()=>{throw new Error('scheduler');});
    assert.equal(runner.start(),false);
    assert.equal((await runner.status()).lastCycle,'schedule_failed');
    assert.equal((await runner.status()).running,false);
  });
});
