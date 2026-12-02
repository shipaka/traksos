import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetDefect, DefectHistoryError, type DefectEvent} from '../src/domain/fleetDefectLifecycle.ts';
const key={ownerId:'company',vehicleId:'truck',defectId:'defect'};
const base=(id:string,atMs:number)=>({id,atMs,actorId:'staff'});
const reported:DefectEvent={...base('1',1),kind:'reported',description:'Повреждение узла',inspectionRef:'inspection-1'};
const triage:DefectEvent={...base('2',2),kind:'triaged',priority:'urgent',reason:'Требуется ремонт'};
const assign:DefectEvent={...base('3',3),kind:'assigned',responsibleId:'mechanic',dueMs:10};
const defer:DefectEvent={...base('4',4),kind:'deferred',dueMs:12,reason:'Ожидание детали'};
const start:DefectEvent={...base('5',5),kind:'repair_started',repairRef:'repair-1'};
const repair:DefectEvent={...base('6',6),kind:'repair_reported',evidenceRef:'repair-proof'};
const confirm:DefectEvent={...base('7',7),kind:'confirmed',evidenceRef:'inspection-proof',reason:'Результат проверен'};
const project=(events:DefectEvent[],asOf=20)=>projectFleetDefect(key,events,asOf);
const code=(s:string)=>(e:unknown)=>e instanceof DefectHistoryError&&e.code===s;
test('a report and deferred repair remain open and overdue only after deadline',()=>{
  const events=[reported,triage,assign,defer];
  assert.equal(project(events,12).overdue,false);
  const r=project(events,13);
  assert.equal(r.status,'deferred');assert.equal(r.overdue,true);
  assert.equal(r.responsibleId,'mechanic');assert.equal(r.roadworthiness,'not_assessed');
});
test('reported repairs require separate verification; resolution is not roadworthiness',()=>{
  const events=[reported,triage,assign,defer,start,repair];
  assert.equal(project(events).status,'awaiting_confirmation');
  assert.equal(project(events).confirmationRef,null);
  const r=project([...events,confirm]);
  assert.equal(r.status,'resolved');assert.equal(r.overdue,false);
  assert.equal(r.confirmationRef,'inspection-proof');assert.equal(r.roadworthiness,'not_assessed');
});
test('no bypass from open defect to closure; no edits to resolved defect',()=>{
  assert.throws(()=>project([reported,confirm]),code('confirmation_required'));
  assert.throws(()=>project([reported,triage,assign,start,repair,confirm,{...base('8',8),kind:'assigned',responsibleId:'x',dueMs:null}]),code('resolved_defect'));
});
test('critical or unclassified defects cannot be deferred; escalation reopens deferred defect',()=>{
  assert.throws(()=>project([reported,assign,defer]),code('invalid_deferral'));
  const critical:DefectEvent={...triage,priority:'critical'};
  assert.throws(()=>project([reported,critical,assign,defer]),code('invalid_deferral'));
  const r=project([reported,triage,assign,defer,{...base('8',8),kind:'triaged',priority:'critical',reason:'Осмотр'}]);
  assert.equal(r.status,'open');assert.equal(r.deferredReason,null);assert.equal(r.priority,'critical');
});
test('reassignment cannot extend deferred deadline without a reason',()=>{
  assert.throws(()=>project([reported,triage,assign,defer,{...base('8',8),kind:'assigned',responsibleId:'new',dueMs:15}]),code('deferred_deadline_requires_reason'));
});
test('reopening retains old history but clears stale resolution and responsibility',()=>{
  const events:DefectEvent[]=[reported,triage,assign,start,repair,confirm,{...base('8',8),kind:'reopened',reason:'Повторный дефект'}];
  const r=project(events);
  assert.equal(r.status,'open');assert.equal(r.priority,'unclassified');assert.equal(r.resolvedAtMs,null);
  assert.equal(r.responsibleId,null);assert.equal(r.repairEvidenceRef,null);
  assert.deepEqual(r.history,events);assert.notEqual(r.history[0],events[0]);
});
test('duplicate, out-of-order and future events fail closed',()=>{
  assert.throws(()=>project([reported,triage,triage]),code('duplicate_event'));
  assert.throws(()=>project([reported,assign,triage]),code('invalid_event'));
  assert.throws(()=>project([reported,triage],1),code('invalid_event'));
});
