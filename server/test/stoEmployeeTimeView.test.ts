import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeStoTimeView,formatStoClosedTime,isStoTimeViewFresh,stoTimeQuery,type StoTimeView}
  from '../../web/src/screens/stoEmployeeTimeView.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const empty:StoTimeView={...scope,revision:0,state:'not_started',recordedClosedMs:0,
  activeSinceMs:null,startedAtMs:null,finishedAtMs:null,corrections:0};
const working:StoTimeView={...empty,revision:3,state:'working',startedAtMs:1000,
  activeSinceMs:5000,recordedClosedMs:2000};
test('P12-11 exact query scope and valid empty state',()=>{
  assert.deepEqual(Object.fromEntries(new URLSearchParams(stoTimeQuery(scope))),scope);
  assert.deepEqual(decodeStoTimeView(empty,scope),empty);
  assert.throws(()=>stoTimeQuery({...scope,employeeId:'bad'}));
});
test('P12-11 rejects foreign booking, employee or station and extra data',()=>{
  for(const key of ['bookingId','employeeId','stationId'] as const)
    assert.throws(()=>decodeStoTimeView({...empty,[key]:id(9)},scope));
  assert.throws(()=>decodeStoTimeView({...empty,otherBookingIds:[id(9)]},scope));
  assert.throws(()=>decodeStoTimeView(null,scope));
});
test('P12-11 invalid durations or revisions are not rendered',()=>{
  for(const v of [-1,0.5,NaN,Infinity,'0'])
    assert.throws(()=>decodeStoTimeView({...empty,recordedClosedMs:v},scope));
  for(const v of [-1,10001,0.5])
    assert.throws(()=>decodeStoTimeView({...empty,revision:v},scope));
});
test('P12-11 validates lifecycle fields without inventing closed intervals',()=>{
  assert.deepEqual(decodeStoTimeView(working,scope),working);
  assert.throws(()=>decodeStoTimeView({...working,recordedClosedMs:4001},scope));
  assert.throws(()=>decodeStoTimeView({...working,activeSinceMs:null},scope));
  assert.throws(()=>decodeStoTimeView({...empty,startedAtMs:10},scope));
  assert.throws(()=>decodeStoTimeView({...working,state:'paused'},scope));
  assert.throws(()=>decodeStoTimeView({...working,state:'unknown'},scope));
});
test('P12-11 finished corrected time preserves canonical duration without re-estimation',()=>{
  const finished={...working,state:'finished',activeSinceMs:null,finishedAtMs:6000,
    recordedClosedMs:6000,corrections:1};
  assert.deepEqual(decodeStoTimeView(finished,scope),finished);
  assert.throws(()=>decodeStoTimeView({...finished,corrections:0},scope));
  assert.throws(()=>decodeStoTimeView({...finished,finishedAtMs:999},scope));
});
test('P12-11 displays closed duration only, including long periods',()=>{
  assert.equal(formatStoClosedTime(0),'0 ч 0 мин 0 сек');
  assert.equal(formatStoClosedTime(90061999),'25 ч 1 мин 1 сек');
  assert.throws(()=>formatStoClosedTime(-1));
});
test('P12-11 local freshness expires and fails closed on invalid monotonic input',()=>{
  assert.equal(isStoTimeViewFresh(100,30099),true);
  assert.equal(isStoTimeViewFresh(100,30100),false);
  assert.equal(isStoTimeViewFresh(100,99),false);
  assert.equal(isStoTimeViewFresh(NaN,100),false);
});
