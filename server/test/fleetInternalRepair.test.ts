import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetInternalRepair,type InternalRepairEvent,type RepairReport} from '../src/domain/fleetInternalRepair.ts';
const s={organizationId:'org',vehicleId:'truck',repairId:'repair'};
const b=(id:string,atMs:number,actorId='mechanic')=>({id,atMs,actorId});
const opened:InternalRepairEvent={...b('o',1),kind:'opened',description:'Замена детали',defectIds:['defect'],plannedEndMs:50};
const started:InternalRepairEvent={...b('s',2),kind:'started'};
const report:RepairReport={finishedAtMs:30,workSummary:'Работа выполнена',evidenceRef:'document',
  labor:[{lineId:'l1',workerId:'worker-a',fromMs:3,toMs:20,description:'Снятие'},
    {lineId:'l2',workerId:'worker-b',fromMs:3,toMs:25,description:'Монтаж'}],
  materials:[{lineId:'m1',skuId:'sku',issueId:'issue',quantity:1}]};
const reported:InternalRepairEvent={...b('r',31),kind:'reported',report};
const confirmed:InternalRepairEvent={...b('c',32,'reviewer'),kind:'confirmed',basis:'Проверено',evidenceRef:'check'};
test('own work requires independent confirmation and records person-time without finance or stock side effects',()=>{
  const r=projectFleetInternalRepair(s,[opened,started,reported,confirmed],100);
  assert.equal(r.state,'confirmed');assert.equal(r.laborMs,39);assert.equal(r.confirmedBy,'reviewer');
  assert.equal(r.platformOrderCreated,false);assert.equal(r.stockMovementCreated,false);assert.equal(r.financialOperationCreated,false);
  assert.equal(r.roadworthinessAssessed,false);
});
test('report cannot self-confirm, skip work or change after confirmation',()=>{
  assert.throws(()=>projectFleetInternalRepair(s,[opened,started,reported,{...confirmed,actorId:'mechanic'}],100),/internal_repair_confirmation_required/);
  assert.throws(()=>projectFleetInternalRepair(s,[opened,reported],100),/invalid_internal_repair_transition/);
  assert.throws(()=>projectFleetInternalRepair(s,[opened,started,reported,confirmed,{...b('x',40),kind:'returned_for_revision',reason:'Правка'}],100),/invalid_internal_repair_transition/);
});
test('return from review discards pending totals, permits new report and retains history in events',()=>{
  const returned:InternalRepairEvent={...b('v',32),kind:'returned_for_revision',reason:'Уточнить'};
  const r=projectFleetInternalRepair(s,[opened,started,reported,returned],100);
  assert.equal(r.state,'in_progress');assert.equal(r.laborMs,null);assert.equal(r.report,null);assert.equal(r.overdue,true);
  const x=projectFleetInternalRepair(s,[opened,started,reported,returned,{...reported,id:'r2',atMs:40},{...confirmed,id:'c2',atMs:41}],100);
  assert.equal(x.state,'confirmed');
});
test('overlapping labor of one worker, duplicated issues and future finish are rejected',()=>{
  const invalid=(r:RepairReport)=>projectFleetInternalRepair(s,[opened,started,{...reported,report:r}],100);
  assert.throws(()=>invalid({...report,labor:[report.labor[0],{...report.labor[1],workerId:'worker-a'}]}),/overlapping_repair_labor/);
  assert.throws(()=>invalid({...report,materials:[report.materials[0],{...report.materials[0],lineId:'m2'}]}),/duplicate_repair_line/);
  assert.throws(()=>invalid({...report,finishedAtMs:32}),/invalid_internal_repair_report/);
});
test('only unstarted repair can be cancelled; no auto release of materials',()=>{
  const cancelled:InternalRepairEvent={...b('x',4),kind:'cancelled',reason:'Не требуется'};
  assert.equal(projectFleetInternalRepair(s,[opened,cancelled],100).state,'cancelled');
  assert.throws(()=>projectFleetInternalRepair(s,[opened,started,cancelled],100),/invalid_internal_repair_transition/);
});
