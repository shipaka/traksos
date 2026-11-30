import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fleetResponsibilityReport,type ResponsibilityEvent,type ResponsibilityAssignment} from '../src/domain/fleetResponsibilityReport.ts';

const row=(eventId:string,atMs:number,more:Partial<ResponsibilityEvent>={}):ResponsibilityEvent=>({
  organizationId:'org',vehicleId:'truck',source:'defects',eventId,atMs,metric:'defect_reported',evidence:'confirmed',...more});
const assignment=(assigneeId:string,fromMs:number,toMs:number|null,more:Partial<ResponsibilityAssignment>={}):ResponsibilityAssignment=>({
  organizationId:'org',vehicleId:'truck',dimension:'mechanic',assigneeId,fromMs,toMs,...more});
const report=(events:ResponsibilityEvent[],assignments:ResponsibilityAssignment[],more:Record<string,unknown>={})=>
  fleetResponsibilityReport({organizationId:'org',vehicleIds:['truck'],period:{fromMs:100,toMs:200},
    dimension:'mechanic',metrics:['defect_reported','repair_confirmed'],coverage:'complete',events,assignments,...more});

test('historical assignment at event time, half-open boundaries and selectable metrics',()=>{
  const r=report([row('a',100),row('b',150),row('outside',200),row('other',155,{metric:'inspection_confirmed'})],
    [assignment('old',0,150),assignment('new',150,null)]);
  assert.deepEqual(r.groups,[{groupId:'new',counts:{defect_reported:1,repair_confirmed:0}},
    {groupId:'old',counts:{defect_reported:1,repair_confirmed:0}}]);
  assert.equal(r.observed?.defect_reported,2);
});
test('unassigned, ambiguous and unconfirmed are separate and do not inflate groups',()=>{
  const r=report([row('a',110),row('b',130),row('c',160),row('d',165,{evidence:'unconfirmed'})],
    [assignment('one',100,150),assignment('two',120,140),assignment('one',100,150)]);
  assert.equal(r.groups[0].counts.defect_reported,1);
  assert.equal(r.ambiguous?.defect_reported,1);
  assert.equal(r.unassigned?.defect_reported,1);
  assert.equal(r.unconfirmed?.defect_reported,1);
  assert.equal(r.observed?.defect_reported,3);
});
test('identical event replay is counted once; conflicting identity excluded',()=>{
  const a=row('a',110),b=row('b',120);
  const r=report([a,{...a},b,{...b,metric:'repair_confirmed'}],[assignment('one',100,null)]);
  assert.equal(r.conflictingEvents,1);
  assert.equal(r.coverage,'partial');
  assert.equal(r.observed?.defect_reported,1);
  assert.equal(r.observed?.repair_confirmed,0);
});
test('branch and mechanic dimensions independent; invalid foreign scope fails closed',()=>{
  const assignments=[assignment('mechanic',0,null),assignment('branch',0,null,{dimension:'branch'})];
  const r=report([row('a',110)],assignments,{dimension:'branch'});
  assert.equal(r.groups[0].groupId,'branch');
  assert.throws(()=>report([row('x',110,{organizationId:'foreign'})],assignments),/scope mismatch/);
  assert.throws(()=>report([], [assignment('private',0,null,{vehicleId:'foreign'})]),/scope mismatch/);
});
test('unknown coverage never yields fake zero; partial coverage is explicit',()=>{
  const a=[assignment('one',0,null)];
  const unavailable=report([row('a',110)],a,{coverage:'unavailable'});
  assert.equal(unavailable.observed,null);
  assert.deepEqual(unavailable.groups,[]);
  const partial=report([],a,{coverage:'partial'});
  assert.equal(partial.coverage,'partial');
  assert.equal(partial.observed?.defect_reported,0);
});
