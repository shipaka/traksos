import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFleetDefectDeadlineCalendar,type DefectDeadlineInput} from '../src/domain/fleetDefectDeadlineCalendar.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),vehicleId=id(2);
const asOfMs=Date.parse('2026-12-02T10:00:00Z'),reportedAtMs=Date.parse('2026-11-01T10:00:00Z');
type D=NonNullable<DefectDeadlineInput['defects']>['items'][number];
function defect(n:number,dueMs:number|null,change:Partial<D>={}):D{
  return {ownerId:organizationId,vehicleId,defectId:id(n),description:'Неисправность '+n,
    status:'open',priority:'routine',dueMs,responsibleId:id(3),reportedAtMs,lastEventAtMs:reportedAtMs,
    roadworthiness:'not_assessed',overdue:dueMs!==null&&dueMs<asOfMs,...change};
}
const base:DefectDeadlineInput={organizationId,audience:'mechanic',asOfMs,
  vehicles:{complete:true,items:[{vehicleId,label:'Тягач'}]},defects:{complete:true,items:[]}};
const view=(items:D[],extra:Partial<DefectDeadlineInput>={})=>buildFleetDefectDeadlineCalendar(
  {...base,defects:{complete:true,items},...extra},'2026-12-02','2026-12-03');
test('Moscow civil date determines inclusive range, not UTC date',()=>{
  const r=view([defect(4,Date.parse('2026-12-01T21:00:00Z')),defect(5,Date.parse('2026-12-03T20:59:59Z')),
    defect(6,Date.parse('2026-12-03T21:00:00Z'))]);
  assert.deepEqual(r.summary?.inRange.items.map(x=>x.day),['2026-12-02','2026-12-03']);
  assert.equal(r.summary?.outsideRange,1);
});
test('overdue backlog before range and missing deadlines remain separate',()=>{
  const r=view([defect(4,Date.parse('2026-11-30T10:00:00Z')),defect(5,null,{responsibleId:null}),
    defect(6,asOfMs),defect(7,asOfMs-1,{status:'resolved',overdue:false})]);
  assert.equal(r.summary?.observedOpen,3);assert.equal(r.summary?.observedOverdue,1);
  assert.equal(r.summary?.overdueBeforeRange.observedCount,1);assert.equal(r.summary?.undated.observedCount,1);
  assert.equal(r.summary?.undated.items[0]?.assigned,false);assert.equal(r.summary?.inRange.items[0]?.overdue,false);
  assert.equal(r.bookingCreated,false);assert.equal(r.roadworthinessAssessed,false);
});
test('unavailable, partial and genuinely empty are distinct',()=>{
  assert.equal(view([],{defects:null}).summary,null);
  assert.equal(view([],{defects:null}).coverage,'unavailable');
  assert.equal(view([],{defects:{complete:false,items:[]}}).coverage,'partial');
  assert.equal(view([],{vehicles:{complete:false,items:[]}}).coverage,'partial');
  assert.equal(view([]).coverage,'complete');assert.equal(view([]).summary?.observedOpen,0);
});
test('pending confirmation and in-repair remain open with existing canonical statuses',()=>{
  const r=view([defect(4,asOfMs,{status:'awaiting_confirmation'}),defect(5,asOfMs,{status:'in_repair'})]);
  assert.equal(r.summary?.observedOpen,2);
  assert.deepEqual(r.summary?.inRange.items.map(x=>x.status),['awaiting_confirmation','in_repair']);
});
test('foreign organization/vehicle, duplicate record and incorrect status evidence reject',()=>{
  const d=defect(4,asOfMs);
  for(const items of [[{...d,ownerId:id(99)}],[{...d,vehicleId:id(99)}],[d,d],
    [{...d,overdue:true}],[{...d,lastEventAtMs:asOfMs+1}]]){
    assert.throws(()=>view(items),/invalid_defect_deadline_snapshot/);
  }
});
test('bounded display preserves total counts, stable order and no private employee IDs',()=>{
  const items=Array.from({length:105},(_,i)=>defect(i+100,asOfMs+i));
  const r=view([...items].reverse()),b=r.summary?.inRange;
  assert.equal(b?.observedCount,105);assert.equal(b?.items.length,100);assert.equal(b?.more,true);
  assert.equal(b?.items[0]?.defectId,id(100));
  assert.equal('responsibleId' in b!.items[0],false);
});
test('invalid dates, reversed range or longer than 62 days rejected',()=>{
  for(const [a,b] of [['2026-02-30','2026-03-01'],['2026-12-03','2026-12-02'],['2026-01-01','2026-04-01']]){
    assert.throws(()=>buildFleetDefectDeadlineCalendar(base,a,b),/invalid_defect_deadline_range/);
  }
});
