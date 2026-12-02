import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeFleetMechanicWorkload,type WorkloadInput} from '../src/domain/fleetMechanicWorkload.ts';
import type {DefectEvent} from '../src/domain/fleetDefectLifecycle.ts';
import {projectFleetInternalRepair,type InternalRepairEvent} from '../src/domain/fleetInternalRepair.ts';
const org='org',vehicle='truck';
const b=(id:string,atMs:number,actorId='staff')=>({id,atMs,actorId});
const h=(defectId:string,events:DefectEvent[])=>({key:{ownerId:org,vehicleId:vehicle,defectId},events});
const report=(repairId:string,fromMs:number,toMs:number,confirmed=true)=>{
  const events:InternalRepairEvent[]=[
    {...b('o',1),kind:'opened',description:'Работы',defectIds:[],plannedEndMs:null},
    {...b('s',2),kind:'started'},
    {...b('r',toMs),kind:'reported',report:{finishedAtMs:toMs,workSummary:'Работа',evidenceRef:'doc',
      labor:[{lineId:'l',workerId:'a',fromMs,toMs,description:'Монтаж'}],materials:[]}}];
  if(confirmed)events.push({...b('c',toMs+1,'reviewer'),kind:'confirmed',basis:'Проверено',evidenceRef:'check'});
  return projectFleetInternalRepair({organizationId:org,vehicleId:vehicle,repairId},events,100);
};
const base:WorkloadInput={organizationId:org,period:{fromMs:10,toMs:50},asOfMs:100,complete:true,vehicles:[vehicle],
  workers:[{workerId:'a',label:'Механик 1'},{workerId:'b',label:'Механик 2'}],defects:[],repairs:[]};
test('responsibility clipped to period, current assignment and overdue separately',()=>{
  const defects=[h('d',[{...b('r',1),kind:'reported',description:'Дефект'},
    {...b('a',5),kind:'assigned',responsibleId:'a',dueMs:40},
    {...b('b',30),kind:'assigned',responsibleId:'b',dueMs:40}])];
  const r=summarizeFleetMechanicWorkload({...base,defects});
  const a=r.items.find(x=>x.workerId==='a')!,z=r.items.find(x=>x.workerId==='b')!;
  assert.equal(a.assignmentMs,20);assert.equal(z.assignmentMs,20);
  assert.equal(a.openDefects,0);assert.equal(z.overdueDefects,1);
  assert.equal(r.availabilityAssessed,false);
});
test('confirmed labor clipped; pending work not counted; adjacent intervals allowed',()=>{
  const r=summarizeFleetMechanicWorkload({...base,repairs:[report('one',5,20),report('two',20,30),report('pending',30,40,false)]});
  assert.equal(r.confirmedLaborMs,20);assert.equal(r.items[0].confirmedRepairCount,2);
  assert.equal(r.payrollCalculated,false);
});
test('overlapping confirmed time across repairs refuses doubled report',()=>{
  assert.throws(()=>summarizeFleetMechanicWorkload({...base,repairs:[report('one',5,20),report('two',15,30)]}),/conflicting_confirmed_labor/);
});
test('unlisted staff stays aggregated, partial coverage explicit; foreign repair denied',()=>{
  const r=summarizeFleetMechanicWorkload({...base,workers:[],complete:false,repairs:[report('one',5,20)]});
  assert.equal(r.unlistedLaborMs,10);assert.equal(r.items.length,0);assert.equal(r.complete,false);
  assert.throws(()=>summarizeFleetMechanicWorkload({...base,repairs:[{...report('one',5,20),organizationId:'foreign'}]}),/invalid_mechanic_workload/);
});
