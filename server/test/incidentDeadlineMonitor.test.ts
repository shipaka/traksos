import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IncidentDeadlineMonitor} from '../src/services/incidentDeadlineMonitor.ts';

const opts={intervalMs:60000,batchSize:2,maxBatches:3,now:()=>1000};
const deferred=()=>{let resolve!:(n:number)=>void;const promise=new Promise<number>(r=>{resolve=r;});return {promise,resolve};};

test('deadline monitor bounds work and preserves one observation time per cycle',async()=>{
  const calls:number[][]=[];
  const monitor=new IncidentDeadlineMonitor({async sweepExpired(now,limit){calls.push([now,limit]);return 2;}},opts);
  assert.deepEqual(await monitor.runOnce(),{state:'batch_budget',processed:6,completedBatches:3,observedAtMs:1000});
  assert.deepEqual(calls,[[1000,2],[1000,2],[1000,2]]);
  assert.equal(monitor.snapshot().inFlight,false);
});

test('short batch stops cycle without claiming global backlog is empty',async()=>{
  let calls=0;
  const monitor=new IncidentDeadlineMonitor({async sweepExpired(){return ++calls===1?2:1;}},opts);
  assert.deepEqual(await monitor.runOnce(),{state:'short_batch',processed:3,completedBatches:2,observedAtMs:1000});
  assert.equal(calls,2);
});

test('DB failure preserves acknowledged partial progress and later cycles recover',async()=>{
  let calls=0;
  const monitor=new IncidentDeadlineMonitor({async sweepExpired(){calls++;if(calls===1)return 2;if(calls===2)throw new Error('secret');return 0;}},opts);
  assert.deepEqual(await monitor.runOnce(),{state:'failed',processed:2,completedBatches:1,observedAtMs:1000});
  assert.equal(JSON.stringify(monitor.snapshot()).includes('secret'),false);
  assert.deepEqual(await monitor.runOnce(),{state:'short_batch',processed:0,completedBatches:1,observedAtMs:1000});
});

test('concurrent calls do not overlap and result snapshots are independent',async()=>{
  const wait=deferred();let calls=0;
  const monitor=new IncidentDeadlineMonitor({sweepExpired(){calls++;return wait.promise;}},opts);
  const a=monitor.runOnce(),b=monitor.runOnce();
  await Promise.resolve();
  assert.equal(calls,1);assert.equal(monitor.snapshot().inFlight,true);
  wait.resolve(0);
  const [first,second]=await Promise.all([a,b]);first.processed=99;
  assert.equal(second.processed,0);assert.equal(monitor.snapshot().last?.processed,0);
});

test('explicit start and stop wait for actual accepted work without another cycle',async()=>{
  const wait=deferred();let calls=0;
  const monitor=new IncidentDeadlineMonitor({sweepExpired(){calls++;return wait.promise;}},opts);
  assert.equal(monitor.snapshot().running,false);assert.equal(calls,0);
  assert.equal(monitor.start(),true);assert.equal(monitor.start(),false);
  await Promise.resolve();assert.equal(calls,1);
  let stopped=false;
  const stopping=monitor.stop().then(()=>{stopped=true;});
  await Promise.resolve();assert.equal(stopped,false);assert.equal(monitor.start(),false);
  wait.resolve(0);await stopping;
  assert.equal(monitor.snapshot().running,false);assert.equal(monitor.snapshot().inFlight,false);
  assert.equal(calls,1);
});

test('invalid bounds or clock cannot trigger a sweep',async()=>{
  const journal={async sweepExpired(){throw new Error('must not call');}};
  for(const patch of [{intervalMs:0},{batchSize:501},{maxBatches:21},{maxBatches:1.5}])
    assert.throws(()=>new IncidentDeadlineMonitor(journal,{...opts,...patch}),/incident_monitor_invalid_options/);
  const monitor=new IncidentDeadlineMonitor(journal,{...opts,now:()=>NaN});
  assert.deepEqual(await monitor.runOnce(),{state:'failed',processed:0,completedBatches:0,observedAtMs:null});
});
