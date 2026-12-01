import test from 'node:test';
import assert from 'node:assert/strict';
import {projectComponentServicePlan,type ComponentServicePolicy,type VerifiedComponentOdometer} from '../src/domain/fleetComponentServicePlan.ts';
import type {ComponentEvent} from '../src/domain/fleetComponentLifecycle.ts';
import type {VerifiedServiceCycle} from '../src/domain/fleetComponentServiceCycles.ts';
const day=86400000,scope={organizationId:'org',vehicleId:'truck'};
const base=(id:string,d:number,odometerKm:number|null)=>({id,actorId:'staff',atMs:d*day,recordedAtMs:d*day,odometerKm,
  evidence:{sourceType:'inspection' as const,sourceRef:'verified'},reason:'confirmed'});
const reg:ComponentEvent={...base('reg',0,null),kind:'registered',component:{componentId:'c',kind:'aggregate',label:'Агрегат',manufacturer:'maker',article:'A1',serial:null}};
const install:ComponentEvent={...base('mount',1,1000),kind:'installed',componentId:'c',position:'P1'};
const move:ComponentEvent={...base('move',6,1500),kind:'repositioned',moves:[{componentId:'c',position:'P2'}]};
const policy:ComponentServicePolicy={componentId:'c',installationEventId:'mount',revisionId:'root',source:'owner_confirmed',intervalDays:10,intervalKm:1000,leadDays:2,leadKm:100};
const cycle:VerifiedServiceCycle={...scope,componentId:'c',installationEventId:'mount',rootPolicyRevisionId:'root',
  previousRevisionId:'root',revisionId:'cycle1',evidence:{kind:'internal_repair',repairId:'r1',confirmationRef:'verified1',
    finishedAtMs:5*day,confirmedAtMs:6*day,recordedAtMs:7*day,verified:true},
  baselineMileage:{km:1400,verified:true,continuousFromPrevious:true}};
const reading:VerifiedComponentOdometer={vehicleId:'truck',atMs:10*day,km:1950,verified:true,continuousFromInstallationIds:['mount'],continuousFromCycleRevisionIds:['cycle1']};
const run=(cycles:VerifiedServiceCycle[]=[],odometer:VerifiedComponentOdometer|null=reading,events:ComponentEvent[]=[reg,install,move])=>
  projectComponentServicePlan({scope,events,asOfMs:10*day,policies:[policy],odometer,maxReadingAgeMs:day,cycles});
test('confirmed service restarts interval from actual service, not confirmation or move',()=>{
  const r=run([cycle]).items[0];
  assert.equal(r.installationEventId,'mount');assert.equal(r.installedAtMs,day);assert.equal(r.currentPosition,'P2');
  assert.equal(r.policyRevisionId,'cycle1');assert.equal(r.serviceBaselineAtMs,5*day);assert.equal(r.dueAtMs,15*day);
  assert.equal(r.usedKm,550);assert.equal(r.km.remaining,450);assert.equal(r.serviceHistory.length,1);
});
test('unknown service mileage never falls back to original mounting reading',()=>{
  const r=run([{...cycle,baselineMileage:null}]).items[0];
  assert.equal(r.km.status,'unknown');assert.equal(r.usedKm,null);assert.equal(r.dueAtMs,15*day);
  assert.equal(run([cycle],{...reading,continuousFromCycleRevisionIds:[]}).items[0].km.status,'unknown');
});
test('reject branch, duplicate repair, backdated evidence and wrong mounting',()=>{
  const later={...cycle,revisionId:'cycle2',previousRevisionId:'cycle1',evidence:{...cycle.evidence,finishedAtMs:8*day,confirmedAtMs:9*day,recordedAtMs:9*day}};
  assert.throws(()=>run([cycle,later]),/invalid_component_service_cycle_history/);
  assert.throws(()=>run([{...cycle,previousRevisionId:'other'}]),/invalid_component_service_cycle_history/);
  assert.throws(()=>run([{...cycle,evidence:{...cycle.evidence,confirmedAtMs:11*day}}]),/invalid_component_service_cycle_history/);
  assert.throws(()=>run([{...cycle,installationEventId:'other'}]),/invalid_component_service_cycle_scope/);
});
test('later distinct service creates a new revision and changes reminder key',()=>{
  const later:VerifiedServiceCycle={...cycle,revisionId:'cycle2',previousRevisionId:'cycle1',
    evidence:{...cycle.evidence,repairId:'r2',confirmationRef:'verified2',finishedAtMs:8*day,confirmedAtMs:9*day,recordedAtMs:9*day},
    baselineMileage:{km:1800,verified:true,continuousFromPrevious:true}};
  const r=run([cycle,later],{...reading,km:2750,continuousFromCycleRevisionIds:['cycle2']}).items[0];
  assert.equal(r.serviceHistory.length,2);assert.equal(r.dueAtMs,18*day);
  assert.equal(r.candidate?.key,JSON.stringify(['org','truck','c','mount','cycle2']));
});
test('empty chain preserves original behavior, removed component cannot restart a cycle',()=>{
  assert.equal(run().items[0].policyRevisionId,'root');
  const removed:ComponentEvent={...base('removed',8,1800),kind:'removed',componentId:'c'};
  assert.throws(()=>run([cycle],reading,[reg,install,move,removed]),/invalid_component_service_cycle_scope/);
});
