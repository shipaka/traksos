import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeStoTimeHistory,currentStoTimeHistory,formatStoHistoryUtc} from '../../web/src/screens/stoEmployeeTimeHistoryView.ts';
import type {StoTimeView} from '../../web/src/screens/stoEmployeeTimeView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const summary:StoTimeView={...scope,revision:7,state:'finished',recordedClosedMs:0,activeSinceMs:null,
  startedAtMs:100,finishedAtMs:300,corrections:2};
const a={startMs:100,endMs:200},b={startMs:120,endMs:200};
const history={...scope,revision:7,corrections:2,entries:[
  {revision:4,actorId:id(4),recordedAtMs:400,reason:'First',before:[a],after:[b],beforeMs:100,afterMs:80},
  {revision:7,actorId:id(5),recordedAtMs:500,reason:'Second',before:[b],after:[],beforeMs:80,afterMs:0}
]};
test('complete exact audit preserves historical actor, reason, and zero replacement',()=>{
  assert.deepEqual(decodeStoTimeHistory(history,scope,summary),history);
});
test('reject other booking, revision, count, and extra fields',()=>{
  for(const h of [{...history,bookingId:id(9)},{...history,revision:8},{...history,corrections:1},
    {...history,entries:history.entries.slice(1)},{...history,privateField:'secret'}])
    assert.throws(()=>decodeStoTimeHistory(h,scope,summary));
});
test('reject broken chronology, actor identity or missing reason',()=>{
  for(const e of [{...history.entries[1],revision:4},{...history.entries[1],recordedAtMs:399},
    {...history.entries[1],actorId:scope.employeeId},{...history.entries[1],reason:' '}])
    assert.throws(()=>decodeStoTimeHistory({...history,entries:[history.entries[0],e]},scope,summary));
});
test('reject inconsistent before/after totals, continuity and out-of-finish intervals',()=>{
  for(const e of [{...history.entries[1],before:[a],beforeMs:100},{...history.entries[1],afterMs:1},
    {...history.entries[0],before:[{startMs:100,endMs:301}],beforeMs:201}])
    assert.throws(()=>decodeStoTimeHistory({...history,entries:[history.entries[0],e]},scope,summary));
  assert.throws(()=>decodeStoTimeHistory(history,scope,{...summary,recordedClosedMs:1}));
});
test('explicit empty authorized journal differs from unavailable',()=>{
  const s={...summary,corrections:0},h={...history,corrections:0,entries:[]};
  assert.deepEqual(decodeStoTimeHistory(h,scope,s).entries,[]);
  assert.equal(currentStoTimeHistory(null,{value:s,receivedAt:100},scope,101),null);
});
test('history must follow current summary read and both must remain fresh',()=>{
  const h={value:history,receivedAt:110},s={value:summary,receivedAt:100};
  assert.deepEqual(currentStoTimeHistory(h,s,scope,111),history);
  assert.equal(currentStoTimeHistory(h,{...s,receivedAt:120},scope,121),null);
  assert.equal(currentStoTimeHistory(h,s,scope,30100),null);
  assert.equal(currentStoTimeHistory(h,{...s,value:{...summary,revision:8}},scope,111),null);
});
test('explicit UTC retains milliseconds and rejects invalid timestamps',()=>{
  assert.equal(formatStoHistoryUtc(123),'1970-01-01T00:00:00.123Z');
  assert.throws(()=>formatStoHistoryUtc(-1));
  assert.throws(()=>formatStoHistoryUtc(NaN));
});
