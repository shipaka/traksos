import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetReportingUnits,type UnitEvent} from '../src/domain/fleetReportingUnits.ts';
import {projectFleetInternalRepair,type InternalRepairEvent} from '../src/domain/fleetInternalRepair.ts';
import {summarizeReportingUnitRepairs} from '../src/domain/fleetReportingUnitRepairs.ts';
const b=(id:string,atMs:number,actorId='staff')=>({id,atMs,actorId});
const events:UnitEvent[]=[
 {...b('a',1),kind:'unit_created',unitId:'A',unitKind:'branch',parentId:null,label:'A'},
 {...b('b',2),kind:'unit_created',unitId:'B',unitKind:'branch',parentId:null,label:'B'},
 {...b('g',3),kind:'unit_created',unitId:'G',unitKind:'base',parentId:'A',label:'G'},
 {...b('x',10),kind:'vehicle_assigned',vehicleId:'truck',unitId:'G',reason:'Начало'},
 {...b('y',50),kind:'vehicle_assigned',vehicleId:'truck',unitId:'B',reason:'Перевод'},
 {...b('z',80),kind:'vehicle_assigned',vehicleId:'truck',unitId:null,reason:'Снято'}];
const registry=projectFleetReportingUnits('org',events,100);
function repair(repairId:string,fromMs:number,toMs:number,confirmed=true,plannedEndMs:number|null=45){
 const events:InternalRepairEvent[]=[
  {...b('o',1),kind:'opened',description:'Работы',defectIds:[],plannedEndMs},
  {...b('s',2),kind:'started'},
  {...b('r',toMs),kind:'reported',report:{finishedAtMs:toMs,workSummary:'Работа',evidenceRef:'doc',
    labor:[{lineId:'l',workerId:'worker',fromMs,toMs,description:'Монтаж'}],materials:[]}}];
 if(confirmed)events.push({...b('c',toMs+1,'reviewer'),kind:'confirmed',basis:'Проверено',evidenceRef:'check'});
 return projectFleetInternalRepair({organizationId:'org',vehicleId:'truck',repairId},events,100);
}
const base={organizationId:'org',period:{fromMs:0,toMs:100},asOfMs:100,level:'branch' as const,registry,
 members:[{vehicleId:'truck',fromMs:5,toMs:90}],complete:true};
test('transfer splits labor, completion counted once at actual finish with deadline and confirmation delay',()=>{
 const r=summarizeReportingUnitRepairs({...base,repairs:[repair('r1',20,60)]});
 assert.equal(r.summary.completedCount,1);assert.equal(r.summary.confirmedLaborMs,40);
 assert.equal(r.summary.lateCount,1);assert.equal(r.summary.confirmationDelayMs,1);
 assert.equal(r.items.find(x=>x.unitId==='A')?.confirmedLaborMs,30);
 assert.equal(r.items.find(x=>x.unitId==='A')?.completedCount,0);
 assert.equal(r.items.find(x=>x.unitId==='B')?.confirmedLaborMs,10);
 assert.equal(r.items.find(x=>x.unitId==='B')?.completedCount,1);
 assert.equal(r.utilizationAssessed,false);
});
test('pending reports excluded, no deadline is not a late or on-time claim',()=>{
 const r=summarizeReportingUnitRepairs({...base,repairs:[repair('pending',15,30,false),repair('done',60,70,true,null)]});
 assert.equal(r.summary.completedCount,1);assert.equal(r.summary.withDeadlineCount,0);
 assert.equal(r.summary.lateCount,0);assert.equal(r.summary.confirmedLaborMs,10);
});
test('ownership gaps, unknown assignment and missing ancestor remain explicit',()=>{
 const r=summarizeReportingUnitRepairs({...base,level:'base',members:[{vehicleId:'truck',fromMs:5,toMs:30},{vehicleId:'truck',fromMs:55,toMs:90}],
  repairs:[repair('r1',5,60)]});
 assert.equal(r.summary.confirmedLaborMs,30);assert.equal(r.outsideMembershipLaborMs,25);
 assert.equal(r.items.find(x=>x.bucket==='unknown')?.confirmedLaborMs,5);
 assert.equal(r.items.find(x=>x.unitId==='G')?.confirmedLaborMs,20);
 assert.equal(r.items.find(x=>x.bucket==='no_matching_ancestor')?.completedCount,1);
 const x=summarizeReportingUnitRepairs({...base,members:[{vehicleId:'truck',fromMs:5,toMs:40}],repairs:[repair('r1',20,60)]});
 assert.equal(x.outsideMembershipCompletedCount,1);assert.equal(x.summary.completedCount,0);
});
test('overlapping confirmed work refuses double accounting, foreign registry and duplicate repair rejected',()=>{
 assert.throws(()=>summarizeReportingUnitRepairs({...base,repairs:[repair('r1',20,60),repair('r2',30,70)]}),/conflicting_confirmed_labor/);
 assert.throws(()=>summarizeReportingUnitRepairs({...base,organizationId:'other',repairs:[]}),/invalid_unit_repair_snapshot/);
 const x=repair('r1',20,60);
 assert.throws(()=>summarizeReportingUnitRepairs({...base,repairs:[x,x]}),/invalid_unit_repair_snapshot/);
});
