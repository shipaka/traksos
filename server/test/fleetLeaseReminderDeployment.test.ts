import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {createFleetLeaseReminderDeployment,type LeaseReminderDeploymentOptions} from '../src/services/fleetLeaseReminderDeployment.ts';

const pin={deploymentRevision:'a'.repeat(40),approvalEpoch:'12345678-1234-1234-1234-123456789abc',
  database:'traksos',schema:'public',runtimeRole:'lease_runtime'};
function fixture(){
  let calls=0,approvalReads=0,production=true;
  const db={driver:'pg',tx:async()=>{++calls;throw Error('unavailable catalog');}} as unknown as Db;
  const options:LeaseReminderDeploymentOptions={enabled:true,pin,
    authority:{current:()=>{++approvalReads;return {...pin,expiresAtMs:Date.now()+60000};},verify:async()=>false},
    worker:{enabled:true,allowProduction:()=>production,allowWorker:()=>true,intervalMs:1000,
      failureDelayMs:1000,maxTickMs:1000,admissionLimit:1,maxJobs:1,leaseSeconds:15,retrySeconds:30,batchLimit:1,
      boundary:{lockOrganization:async()=>false,membership:async()=>null},
      evidence:{read:async()=>null,stillCurrent:async()=>false}}};
  // Keep the approval immutable for the life of this fixture.
  const fixed={...pin,expiresAtMs:Date.now()+60000};
  options.authority.current=()=>{++approvalReads;return fixed;};
  return {db,options,calls:()=>calls,approvalReads:()=>approvalReads,deny:()=>{production=false;}};
}
test('actual composition disabled by default, never queries on creation',()=>{
  const f=fixture();assert.equal(createFleetLeaseReminderDeployment(f.db),null);
  const d=createFleetLeaseReminderDeployment(f.db,f.options)!;
  assert.equal(d.status().state,'idle');assert.equal(f.calls(),0);assert.equal(f.approvalReads(),0);
});
test('disabled worker or malformed pin refuses composition',()=>{
  const f=fixture();
  assert.throws(()=>createFleetLeaseReminderDeployment(f.db,{...f.options,worker:{...f.options.worker,enabled:false}}));
  assert.throws(()=>createFleetLeaseReminderDeployment(f.db,{...f.options,pin:{...pin,deploymentRevision:'bad'}}));
});
test('catalog unavailable denies actual worker startup before any queue work',async()=>{
  const f=fixture(),d=createFleetLeaseReminderDeployment(f.db,f.options)!;
  assert.equal(await d.start(),false);assert.equal(f.calls(),1);
  assert.equal(d.status().workerRunning,false);await d.shutdown();
  assert.equal(await d.start(),false);
});
test('production denial or shutdown before start issues no query',async()=>{
  const f=fixture();f.deny();const d=createFleetLeaseReminderDeployment(f.db,f.options)!;
  assert.equal(await d.start(),false);await d.shutdown();assert.equal(f.calls(),0);
  const g=fixture(),h=createFleetLeaseReminderDeployment(g.db,g.options)!;
  await h.shutdown();assert.equal(await h.start(),false);assert.equal(g.calls(),0);
});
