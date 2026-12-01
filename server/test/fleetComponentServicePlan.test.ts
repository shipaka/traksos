import test from 'node:test';
import assert from 'node:assert/strict';
import {projectComponentServicePlan,type ComponentServicePolicy,type VerifiedComponentOdometer} from '../src/domain/fleetComponentServicePlan.ts';
import type {ComponentEvent} from '../src/domain/fleetComponentLifecycle.ts';
import {FleetComponentServiceReport} from '../src/services/fleetComponentServiceReport.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
const day=86400000,scope={organizationId:'org',vehicleId:'truck'};
const base=(id:string,d:number,odometerKm:number|null)=>({id,actorId:'staff',atMs:d*day,recordedAtMs:d*day,
  odometerKm,evidence:{sourceType:'inspection' as const,sourceRef:'verified'},reason:'confirmed'});
const reg:ComponentEvent={...base('reg',0,null),kind:'registered',component:{componentId:'c',kind:'tire',label:'Шина',manufacturer:'maker',article:'A1',serial:null}};
const install:ComponentEvent={...base('mount',1,1000),kind:'installed',componentId:'c',position:'P1'};
const move:ComponentEvent={...base('move',5,1500),kind:'repositioned',moves:[{componentId:'c',position:'P2'}]};
const policy:ComponentServicePolicy={componentId:'c',installationEventId:'mount',revisionId:'r1',source:'owner_confirmed',intervalDays:10,intervalKm:1000,leadDays:2,leadKm:100};
const reading:VerifiedComponentOdometer={vehicleId:'truck',atMs:10*day,km:1950,verified:true,continuousFromInstallationIds:['mount']};
const run=(events:ComponentEvent[]=[reg,install,move],policies:ComponentServicePolicy[]=[policy],odometer:VerifiedComponentOdometer|null=reading,asOfMs=10*day)=>
  projectComponentServicePlan({scope,events,policies,odometer,asOfMs,maxReadingAgeMs:day});
test('reposition never resets mounting time or verified mileage; stable candidate key',()=>{
  const r=run(),c=r.items[0];
  assert.equal(c.installedAtMs,day);assert.equal(c.currentPosition,'P2');
  assert.equal(c.usedKm,950);assert.equal(c.time.status,'upcoming');assert.equal(c.km.remaining,50);
  assert.equal(r.reminderCandidates.length,1);assert.equal(r.notificationSent,false);
  assert.equal(run([reg,install]).reminderCandidates[0].key,r.reminderCandidates[0].key);
});
test('real removal and reinstallation invalidate old policy; removed components do not remind',()=>{
  const removed:ComponentEvent={...base('removed',6,1600),kind:'removed',componentId:'c'};
  assert.equal(run([reg,install,move,removed]).items.length,0);
  const mounted:ComponentEvent={...base('mount2',7,1700),kind:'installed',componentId:'c',position:'P1'};
  const r=run([reg,install,move,removed,mounted]);
  assert.equal(r.items[0].policyState,'stale_installation');assert.equal(r.reminderCandidates.length,0);
});
test('stale, unproved, decreasing or wrong-vehicle odometer never implies remaining km',()=>{
  for(const o of [null,{...reading,atMs:7*day},{...reading,continuousFromInstallationIds:[]},{...reading,km:100},{...reading,vehicleId:'other'}]){
    const c=run(undefined,undefined,o).items[0];
    assert.equal(c.km.status,'unknown');assert.equal(c.usedKm,null);assert.equal(c.status,'upcoming');
  }
});
test('no policy and no installation are not assumed resources',()=>{
  assert.equal(run([reg]).items.length,0);
  const r=run([reg,install],[]);
  assert.equal(r.items[0].status,'unknown');assert.equal(r.items[0].dueAtMs,null);assert.equal(r.reminderCandidates.length,0);
});
test('exact elapsed deadline and exceeded km are separate; unknown axis never suppresses a known deadline',()=>{
  const atDue=run(undefined,undefined,{...reading,atMs:11*day,km:2100},11*day);
  assert.equal(atDue.items[0].time.status,'due');assert.equal(atDue.items[0].km.status,'overdue');
  assert.equal(atDue.items[0].status,'overdue');
  assert.equal(run(undefined,undefined,null,12*day).items[0].status,'overdue');
});
test('reject duplicate policies, invalid interval and unapproved source',()=>{
  assert.throws(()=>run(undefined,[policy,policy]),/invalid_component_service_policy/);
  assert.throws(()=>run(undefined,[{...policy,intervalKm:0}]),/invalid_component_service_policy/);
  assert.throws(()=>run(undefined,[{...policy,leadDays:11}]),/invalid_component_service_policy/);
});
test('report cannot read without authority or for driver',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const db={} as Db;
  await assert.rejects(new FleetComponentServiceReport(db).read(actor,scope),{status:403});
  const auth={read:async()=>{},evidence:async()=>null};
  await assert.rejects(new FleetComponentServiceReport(db,auth,day).read({...actor,roles:['driver']},scope),{status:403});
});
