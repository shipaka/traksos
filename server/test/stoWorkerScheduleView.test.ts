import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeWorkerSchedules,loadLabel,minuteInput,parseIntervals,scheduleDays} from '../../web/src/screens/stoWorkerScheduleView.ts';
const workerId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',membershipId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const asOf='2026-12-01T08:00:00.000Z',workers=[{id:workerId}];
const days=scheduleDays(asOf).map(day=>({day,revision:0,state:'unknown',intervals:[],canEdit:true,shiftMs:null,plannedMs:0,outsideMs:null,coverage:'unknown'}));
const raw=[{workerId,membershipId,days}];
test('exact worker and day coverage; no missing roster or duplicate date',()=>{
  assert.equal(decodeWorkerSchedules(raw,workers,[],asOf)[0].days.length,32);
  assert.throws(()=>decodeWorkerSchedules([],workers,[],asOf));
  assert.throws(()=>decodeWorkerSchedules([{...raw[0],workerId:membershipId}],workers,[],asOf));
  assert.throws(()=>decodeWorkerSchedules([{...raw[0],days:[days[0],...days.slice(0,31)]}],workers,[],asOf));
});
test('recompute remaining load and reject forged shift totals',()=>{
  const shifts=[{...days[0],revision:1,state:'work',intervals:[{fromMinute:540,untilMinute:720}],
    shiftMs:3600000,plannedMs:7200000,outsideMs:3600000,coverage:'recorded'},...days.slice(1)];
  const assignments=[{workerId,from:'2026-12-01T08:00:00.000Z',until:'2026-12-01T10:00:00.000Z'}];
  const d=decodeWorkerSchedules([{...raw[0],days:shifts}],workers,assignments,asOf)[0].days[0];
  assert.equal(loadLabel(d),'Есть назначения вне графика');
  assert.throws(()=>decodeWorkerSchedules([{...raw[0],days:[{...shifts[0],outsideMs:0},...shifts.slice(1)]}],workers,assignments,asOf));
});
test('unknown old membership snapshot cannot be edited as empty revision',()=>{
  const old=[{...days[0],revision:3,canEdit:false},...days.slice(1)];
  assert.equal(decodeWorkerSchedules([{...raw[0],days:old}],workers,[],asOf)[0].days[0].canEdit,false);
  assert.throws(()=>decodeWorkerSchedules([{...raw[0],days:[{...old[0],canEdit:true},...old.slice(1)]}],workers,[],asOf));
});
test('midnight and split shift input',()=>{
  assert.equal(minuteInput('24:00',true),1440);
  assert.throws(()=>minuteInput('24:00',false));
  assert.throws(()=>minuteInput('9:00',false));
  assert.throws(()=>parseIntervals([{fromMinute:480,untilMinute:720},{fromMinute:710,untilMinute:900}]));
});
