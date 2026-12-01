import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVehicleTechnicalHistory,type TechnicalHistoryInput} from '../src/domain/vehicleTechnicalHistory.ts';
import type {InternalRepairEvent} from '../src/domain/fleetInternalRepair.ts';
import type {ComponentEvent} from '../src/domain/fleetComponentLifecycle.ts';
const scope={organizationId:'org',vehicleId:'truck'};
const repair:InternalRepairEvent[]=[
  {id:'open',actorId:'owner',atMs:10,kind:'opened',description:'ТО',defectIds:[],plannedEndMs:null},
  {id:'start',actorId:'worker',atMs:20,kind:'started'},
  {id:'report',actorId:'worker',atMs:40,kind:'reported',report:{finishedAtMs:35,workSummary:'Работа',
    labor:[{lineId:'labor',workerId:'worker',description:'ТО',fromMs:20,toMs:35}],
    materials:[{lineId:'material',skuId:'oil',issueId:'issue1',quantity:1}],evidenceRef:'doc'}},
  {id:'confirmed',actorId:'owner',atMs:50,kind:'confirmed',basis:'Проверено',evidenceRef:'proof'}];
const event=(id:string,atMs:number)=>({id,actorId:'owner',atMs,recordedAtMs:atMs,odometerKm:1000,
  reason:'confirmed',evidence:{sourceType:'internal_repair' as const,sourceRef:'repair-link'}});
const components:ComponentEvent[]=[{...event('reg',1),kind:'registered',component:{componentId:'c',kind:'aggregate',label:'Агрегат',manufacturer:null,article:null,serial:null}},
  {...event('mount',2),kind:'installed',componentId:'c',position:'A'}];
const fixture:TechnicalHistoryInput={scope,payerId:'owner',asOfMs:100,fromMs:0,toMs:100,
  internal:{coverage:'complete',items:[{repairId:'r',events:repair}]},external:{coverage:'unavailable',items:[]},
  components:{coverage:'complete',events:components},cycles:{coverage:'complete',items:[{
    policy:{componentId:'c',installationEventId:'mount',revisionId:'root',source:'owner_confirmed',intervalDays:10,intervalKm:null,leadDays:0,leadKm:0},
    cycles:[{...scope,componentId:'c',installationEventId:'mount',rootPolicyRevisionId:'root',previousRevisionId:'root',revisionId:'cycle',
      evidence:{kind:'internal_repair',repairId:'r',confirmationRef:'proof',finishedAtMs:35,confirmedAtMs:50,recordedAtMs:60,verified:true},baselineMileage:null}]}]},
  aliases:[{...scope,sourceType:'internal_repair',sourceRef:'repair-link',repairId:'r',verified:true}],
  postings:{coverage:'partial',items:[{...scope,payerId:'owner',repairKind:'internal_repair',repairId:'r',source:'ledger_entries',operationId:'op',verified:true}]}};
test('work, recorded installation, service cycle and posting reference remain separate evidence',()=>{
  const r=buildVehicleTechnicalHistory(fixture);
  assert.equal(r.works.length,1);assert.equal(r.componentChanges.length,1);assert.equal(r.serviceCycles.length,1);
  assert.equal(r.works[0].materials?.[0].issueId,'issue1');
  assert.equal(r.componentChanges[0].workKey,r.works[0].workKey);
  assert.equal(r.serviceCycles[0].workKey,r.works[0].workKey);
  assert.equal(r.works[0].postingRefs.length,1);assert.equal(r.costTotalsCalculated,false);
});
test('unconfirmed work is not included; material consumption is not an installation',()=>{
  const r=buildVehicleTechnicalHistory({...fixture,internal:{coverage:'partial',items:[{repairId:'r',events:repair.slice(0,3)}]},
    components:{coverage:'unavailable',events:[]},cycles:{coverage:'unavailable',items:[]},aliases:[],postings:{coverage:'unavailable',items:[]}});
  assert.equal(r.works.length,0);assert.equal(r.componentChanges.length,0);assert.equal(r.coverage.components,'unavailable');
});
test('reject duplicate financial operation and wrong payer',()=>{
  const p=fixture.postings.items[0];
  assert.throws(()=>buildVehicleTechnicalHistory({...fixture,postings:{coverage:'partial',items:[p,p]}}),/invalid_vehicle_technical_history/);
  assert.throws(()=>buildVehicleTechnicalHistory({...fixture,postings:{coverage:'partial',items:[{...p,payerId:'other'}]}}),/invalid_vehicle_technical_history/);
});
test('repair proof must match and service must occur during the historical mounting',()=>{
  const chain=fixture.cycles.items[0],cycle=chain.cycles[0];
  assert.throws(()=>buildVehicleTechnicalHistory({...fixture,cycles:{coverage:'complete',items:[{...chain,cycles:[{...cycle,evidence:{...cycle.evidence,confirmationRef:'wrong'}}]}]}}),/invalid_vehicle_technical_history/);
  assert.throws(()=>buildVehicleTechnicalHistory({...fixture,components:{coverage:'complete',events:[...components,{...event('remove',30),kind:'removed',componentId:'c'}]}}),/invalid_vehicle_technical_history/);
});
test('period filters actual work dates independently from component events',()=>{
  const r=buildVehicleTechnicalHistory({...fixture,fromMs:30,toMs:40});
  assert.equal(r.works.length,1);assert.equal(r.serviceCycles.length,1);assert.equal(r.componentChanges.length,0);
});
