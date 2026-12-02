import test from 'node:test';
import assert from 'node:assert/strict';
import {moscowDay,shiftDayStart,parseShiftCommand,scheduleCoverage,shiftDayLoad,type ShiftDay} from '../src/domain/stoWorkerSchedule.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const base={organizationId:id,centerId:id,periodId:id,workerId:id,requestId:id,expectedMembershipId:id,expectedRevision:0,day:'2026-12-01'};
const stamp=(s:string)=>Date.parse(s+':00+03:00');
test('strict revision, day, off and disjoint intervals',()=>{
  assert.equal(parseShiftCommand({...base,state:'off',intervals:[]}).state,'off');
  assert.throws(()=>parseShiftCommand({...base,state:'off',intervals:[{fromMinute:1,untilMinute:2}]}));
  assert.throws(()=>parseShiftCommand({...base,state:'work',intervals:[{fromMinute:60,untilMinute:120},{fromMinute:119,untilMinute:180}]}));
  assert.throws(()=>parseShiftCommand({...base,state:'work',intervals:[]}));
  assert.throws(()=>parseShiftCommand({...base,day:'2026-02-31',state:'off',intervals:[]}));
  assert.throws(()=>parseShiftCommand({...base,state:'off',intervals:[],membershipId:id}));
});
test('unknown is not a day off or a free shift',()=>{
  const from=stamp('2026-12-01T10:00'),until=stamp('2026-12-01T11:00');
  assert.equal(scheduleCoverage([],from,until),'unknown');
  assert.equal(scheduleCoverage([{day:base.day,state:'off',intervals:[]}],from,until),'outside_shift');
});
test('midnight coverage requires explicit adjacent dates',()=>{
  const a:ShiftDay={day:base.day,state:'work',intervals:[{fromMinute:1320,untilMinute:1440}]};
  const b:ShiftDay={day:'2026-12-02',state:'work',intervals:[{fromMinute:0,untilMinute:360}]};
  const from=stamp('2026-12-01T23:00'),until=stamp('2026-12-02T03:00');
  assert.equal(scheduleCoverage([a],from,until),'unknown');
  assert.equal(scheduleCoverage([a,b],from,until),'covered');
  assert.equal(moscowDay(shiftDayStart(b.day)),b.day);
});
test('breaks excluded, adjacent half-open intervals accepted',()=>{
  const d:ShiftDay={day:base.day,state:'work',intervals:[{fromMinute:540,untilMinute:720},{fromMinute:780,untilMinute:1080}]};
  assert.equal(scheduleCoverage([d],stamp('2026-12-01T11:00'),stamp('2026-12-01T13:00')),'outside_shift');
  assert.equal(scheduleCoverage([d],stamp('2026-12-01T09:00'),stamp('2026-12-01T12:00')),'covered');
  assert.equal(scheduleCoverage([{...d,intervals:[{fromMinute:540,untilMinute:720},{fromMinute:720,untilMinute:1080}]}],stamp('2026-12-01T11:00'),stamp('2026-12-01T13:00')),'covered');
});
test('remaining scheduled minutes vs planned minutes and outside-shift load',()=>{
  const d:ShiftDay={day:base.day,state:'work',intervals:[{fromMinute:540,untilMinute:720}]};
  const assignments=[{from:stamp('2026-12-01T10:00'),until:stamp('2026-12-01T13:00')}];
  const now=stamp('2026-12-01T11:00');
  assert.deepEqual(shiftDayLoad(d,assignments,base.day,now),{shiftMs:3600000,plannedMs:7200000,outsideMs:3600000,coverage:'recorded'});
  assert.deepEqual(shiftDayLoad(null,assignments,base.day,now),{shiftMs:null,plannedMs:7200000,outsideMs:null,coverage:'unknown'});
});
