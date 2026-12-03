import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFleetDefectDeadlineCalendar,type DefectDeadlineInput} from '../src/domain/fleetDefectDeadlineCalendar.ts';
import {decodeDefectDeadlineCalendar,validDeadlineRequest} from '../../web/src/screens/fleetDefectDeadlineView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const req={organizationId:id(1),audience:'mechanic' as const,from:'2026-12-02',to:'2026-12-03'};
const asOfMs=Date.parse('2026-12-02T10:00:00Z'),reportedAtMs=Date.parse('2026-11-01T10:00:00Z');
const base:DefectDeadlineInput={organizationId:req.organizationId,audience:req.audience,asOfMs,
  vehicles:{complete:true,items:[{vehicleId:id(2),label:'Тягач'}]},defects:{complete:true,items:[]}};
type D=NonNullable<DefectDeadlineInput['defects']>['items'][number];
const d=(n:number,dueMs:number|null):D=>({ownerId:req.organizationId,vehicleId:id(2),defectId:id(n),
  description:'Дефект',priority:'urgent',status:'open',dueMs,responsibleId:id(3),
  reportedAtMs,lastEventAtMs:reportedAtMs,overdue:dueMs!==null&&dueMs<asOfMs,roadworthiness:'not_assessed'});
const data=()=>buildFleetDefectDeadlineCalendar({...base,defects:{complete:true,items:[
  d(4,Date.parse('2026-12-01T21:00:00Z')),d(5,reportedAtMs),d(6,null)]}},req.from,req.to);
test('real H projection decodes all three categories and Moscow dates',()=>{
  const r=decodeDefectDeadlineCalendar(data(),req);
  assert.equal(r?.summary?.inRange.items[0]?.day,'2026-12-02');
  assert.equal(r?.summary?.overdueBeforeRange.observedCount,1);
  assert.equal(r?.summary?.undated.items[0]?.dueMs,null);
});
test('unavailable and incomplete snapshots remain distinct',()=>{
  for(const [defects,coverage] of [[null,'unavailable'],[{complete:false,items:[]},'partial']] as const){
    const r=buildFleetDefectDeadlineCalendar({...base,defects},req.from,req.to);
    assert.equal(decodeDefectDeadlineCalendar(r,req)?.coverage,coverage);
  }
});
test('foreign scope, range, source or wrong flags reject',()=>{
  for(const patch of [{organizationId:id(99)},{audience:'owner'},{from:'2026-12-01'},
    {timezone:'UTC'},{bookingCreated:true},{roadworthinessAssessed:true}]){
    assert.equal(decodeDefectDeadlineCalendar({...data(),...patch},req),null);
  }
});
test('invalid range and non-existent dates reject',()=>{
  assert.equal(validDeadlineRequest({...req,from:'2026-02-30'}),false);
  assert.equal(validDeadlineRequest({...req,to:'2027-03-01'}),false);
});
test('wrong category, date, overdue, resolved status and duplicate identities reject',()=>{
  for(const patch of [{day:'2026-12-01'},{overdue:false},{status:'resolved'},{defectId:id(5)}]){
    const raw=data();Object.assign(raw.summary!.inRange.items[0]!,patch);
    assert.equal(decodeDefectDeadlineCalendar(raw,req),null);
  }
});
test('contradictory counts, truncation flag and unavailable summary reject',()=>{
  const raw=data();
  assert.equal(decodeDefectDeadlineCalendar({...raw,coverage:'unavailable'},req),null);
  raw.summary!.observedOpen=0;assert.equal(decodeDefectDeadlineCalendar(raw,req),null);
  const other=data();other.summary!.inRange.more=true;
  assert.equal(decodeDefectDeadlineCalendar(other,req),null);
});
test('reconstructed rows omit extraneous private identities',()=>{
  const raw=data();Object.assign(raw.summary!.inRange.items[0]!,{responsibleId:id(3),photoIds:[id(9)]});
  const r=decodeDefectDeadlineCalendar(raw,req);
  assert.ok(r?.summary);assert.equal('responsibleId' in r.summary.inRange.items[0]!,false);
  assert.equal('photoIds' in r.summary.inRange.items[0]!,false);
});

test('visible future deadlines and outside-range future rows cannot inflate overdue count',()=>{
  const raw=buildFleetDefectDeadlineCalendar({...base,defects:{complete:true,items:[
    d(4,Date.parse('2026-12-03T10:00:00Z')),d(5,Date.parse('2026-12-04T10:00:00Z'))
  ]}},req.from,req.to);
  assert.equal(decodeDefectDeadlineCalendar(raw,req)?.summary?.observedOverdue,0);
  raw.summary!.observedOverdue=1;
  assert.equal(decodeDefectDeadlineCalendar(raw,req),null);
});
test('a visible non-overdue row rules out additional overdue rows hidden by truncation',()=>{
  const past=Date.parse('2026-12-02T00:00:00Z'),future=Date.parse('2026-12-03T10:00:00Z');
  const raw=buildFleetDefectDeadlineCalendar({...base,defects:{complete:true,items:[
    d(10,past),...Array.from({length:105},(_,i)=>d(i+11,future))
  ]}},req.from,req.to);
  assert.equal(decodeDefectDeadlineCalendar(raw,req)?.summary?.observedOverdue,1);
  assert.equal(raw.summary!.inRange.more,true);
  raw.summary!.observedOverdue=2;
  assert.equal(decodeDefectDeadlineCalendar(raw,req),null);
});
test('canonical truncation with all visible deadlines overdue permits hidden overdue rows',()=>{
  const raw=buildFleetDefectDeadlineCalendar({...base,defects:{complete:true,items:
    Array.from({length:105},(_,i)=>d(i+10,Date.parse('2026-12-02T00:00:00Z')))
  }},req.from,req.to);
  assert.equal(decodeDefectDeadlineCalendar(raw,req)?.summary?.observedOverdue,105);
});
test('non-overdue row before an overdue row violates canonical order',()=>{
  const raw=buildFleetDefectDeadlineCalendar({...base,defects:{complete:true,items:[
    d(4,Date.parse('2026-12-02T00:00:00Z')),d(5,Date.parse('2026-12-03T10:00:00Z'))
  ]}},req.from,req.to);
  raw.summary!.inRange.items.reverse();
  assert.equal(decodeDefectDeadlineCalendar(raw,req),null);
});
test('after the range an outside-range deadline may genuinely be overdue',()=>{
  const asOf=Date.parse('2026-12-05T10:00:00Z');
  const raw=buildFleetDefectDeadlineCalendar({...base,asOfMs:asOf,defects:{complete:true,items:[
    {...d(4,Date.parse('2026-12-04T10:00:00Z')),overdue:true}
  ]}},req.from,req.to);
  assert.equal(decodeDefectDeadlineCalendar(raw,req)?.summary?.observedOverdue,1);
});
