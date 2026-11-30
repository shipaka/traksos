import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExternalTechnicalStateStore } from '../src/ops/externalTechnicalState.ts';
import type { ExternalObservation } from '../src/ops/externalTechnicalProbe.ts';

const target='https://monitor-target.example';
const policy={failureCount:2,recoveryCount:2,maxGapMs:1000};
function observation(atMs:number,healthy:boolean):ExternalObservation {
  return {atMs,web:'available',api:healthy?'available':'timeout',database:healthy?'available':'unknown'};
}
async function fixture(work:(dir:string,store:ExternalTechnicalStateStore)=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'traksos-watchdog-'));
  try{await work(dir,new ExternalTechnicalStateStore(dir,target));}
  finally{await rm(dir,{recursive:true,force:true});}
}
test('explicit initialization, private file and no automatic reset on missing state',async()=>{
  await fixture(async(dir,store)=>{
    await assert.rejects(store.snapshot(),{code:'ENOENT'});
    await assert.rejects(store.observe(observation(1000,false),policy),{code:'ENOENT'});
    await store.initialize();
    const saved=await store.snapshot();
    assert.equal(saved.state.lastAtMs,null);
    assert.equal((await stat(join(dir,'watchdog-state.json'))).mode&0o777,0o600);
    await assert.rejects(store.initialize(),/already initialized/);
    assert.equal((await store.snapshot()).observerId,saved.observerId);
  });
});
test('restart retains incident and exact notice sequence; duplicate observations are ignored',async()=>{
  await fixture(async(dir,store)=>{
    await store.initialize();
    await store.observe(observation(1000,false),policy);
    const opened=await store.observe(observation(2000,false),policy);
    assert.equal(opened.state.active,true);
    assert.deepEqual(opened.intents.map(e=>[e.sequence,e.kind]),[[1,'opened']]);
    const restarted=new ExternalTechnicalStateStore(dir,target);
    assert.deepEqual(await restarted.observe(observation(2000,false),policy),opened);
    assert.deepEqual(await restarted.observe(observation(1000,true),policy),opened);
    await restarted.observe(observation(3000,true),policy);
    const recovered=await restarted.observe(observation(4000,true),policy);
    assert.equal(recovered.state.active,false);
    assert.equal(recovered.observerId,opened.observerId);
    assert.deepEqual(recovered.intents.map(e=>[e.sequence,e.kind]),[[1,'opened'],[2,'recovered']]);
    assert.deepEqual(await store.snapshot(),recovered);
  });
});
test('exclusive local lock fails closed rather than assuming a stale writer is gone',async()=>{
  await fixture(async(dir,store)=>{
    await store.initialize();
    const lock=join(dir,'watchdog-state.lock');
    await mkdir(lock);
    const before=await readFile(join(dir,'watchdog-state.json'),'utf8');
    await assert.rejects(store.observe(observation(1000,false),policy),{code:'EEXIST'});
    await assert.rejects(store.snapshot(),{code:'EEXIST'});
    assert.equal(await readFile(join(dir,'watchdog-state.json'),'utf8'),before);
    await rm(lock,{recursive:true});
    assert.equal((await store.observe(observation(1000,false),policy)).state.failures,1);
  });
});
test('corrupt, inconsistent or wrong-target state is not overwritten',async()=>{
  await fixture(async(dir,store)=>{
    await store.initialize();
    const path=join(dir,'watchdog-state.json');
    const saved=await readFile(path,'utf8');
    const wrongTarget=new ExternalTechnicalStateStore(dir,'https://different.example');
    await assert.rejects(wrongTarget.snapshot(),/invalid watchdog state/);
    await writeFile(path,'{bad json');
    await assert.rejects(store.initialize());
    await assert.rejects(store.observe(observation(1000,false),policy));
    assert.equal(await readFile(path,'utf8'),'{bad json');
    const parsed=JSON.parse(saved);parsed.state.active=true;
    await writeFile(path,JSON.stringify(parsed));
    await assert.rejects(store.snapshot(),/inconsistent watchdog state/);
  });
});
test('bounded intent history never silently drops an unsent transition',async()=>{
  await fixture(async(_dir,store)=>{
    await store.initialize();
    const immediate={failureCount:1,recoveryCount:1,maxGapMs:1000};
    for(let i=1;i<=128;i++)await store.observe(observation(i,i%2===0),immediate);
    const before=await store.snapshot();
    assert.equal(before.intents.length,128);
    await assert.rejects(store.observe(observation(129,false),immediate),/capacity exhausted/);
    assert.deepEqual(await store.snapshot(),before);
  });
});
