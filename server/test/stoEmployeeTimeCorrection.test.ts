import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeStoCorrectionBasis,parseStoCorrectionUtc,stoCorrectionDraft,makeStoCorrectionCommand}
  from '../../web/src/screens/stoEmployeeTimeCorrection.ts';
import {StoTimeCommandCoordinator,makeStoTimeCommand,type StoTimeCommandContext}
  from '../../web/src/screens/stoEmployeeTimeCommand.ts';
import type {StoTimeView} from '../../web/src/screens/stoEmployeeTimeView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const context:StoTimeCommandContext={...scope,actorId:id(4),authorityEpoch:'grant-1',sessionEpoch:'session-1',mode:'owner-correction'};
const basis={...scope,revision:3,finishedAtMs:10000,recordedClosedMs:5000,corrections:0,
  allowedFromMs:1000,intervals:[{startMs:2000,endMs:7000}]};
const snapshot={value:basis,receivedAt:100};
const changed=stoCorrectionDraft({...basis,intervals:[{startMs:3000,endMs:7000}]});
const summary:StoTimeView={...scope,revision:3,state:'finished',recordedClosedMs:5000,
  activeSinceMs:null,startedAtMs:2000,finishedAtMs:10000,corrections:0};
const command=(draft=changed,reason='Уточнение',confirmed=true)=>makeStoCorrectionCommand(context,snapshot,101,draft,reason,confirmed,id(5));
test('exact basis and UTC draft preserve milliseconds without rounding',()=>{
  assert.deepEqual(decodeStoCorrectionBasis(basis,scope),basis);
  assert.equal(parseStoCorrectionUtc('2026-12-01T12:34:56.789Z'),Date.UTC(2026,11,1,12,34,56,789));
  assert.deepEqual(stoCorrectionDraft(basis),[{start:'1970-01-01T00:00:02.000Z',end:'1970-01-01T00:00:07.000Z'}]);
  for(const s of ['2026-02-30T00:00:00.000Z','2026-12-01T12:00:00','2026-12-01T12:00:00.000+03:00'])
    assert.throws(()=>parseStoCorrectionUtc(s));
});
test('basis rejects other scope, extra fields, invalid interval order and inconsistent total',()=>{
  for(const b of [{...basis,bookingId:id(8)},{...basis,actorId:id(4)},{...basis,recordedClosedMs:1},
    {...basis,intervals:[{startMs:2000,endMs:7000},{startMs:6000,endMs:8000}]},
    {...basis,intervals:[{startMs:0,endMs:5000}]}])
    assert.throws(()=>decodeStoCorrectionBasis(b,scope));
});
test('owner replacement requires explicit reason, confirmation and changed intervals',()=>{
  assert.deepEqual(command(),{...scope,action:'correct',requestId:id(5),expectedRevision:3,
    reason:'Уточнение',intervals:[{startMs:3000,endMs:7000}]});
  assert.throws(()=>command(changed,'   '));
  assert.throws(()=>command(changed,'Причина',false));
  assert.throws(()=>command(stoCorrectionDraft(basis)));
  assert.throws(()=>command(changed,'а'.repeat(1001)));
  assert.deepEqual(command([]).intervals,[]);
});
test('replacement cannot overlap or extend before grant or after original finish',()=>{
  for(const intervals of [[{startMs:999,endMs:7000}],[{startMs:2000,endMs:10001}],
    [{startMs:2000,endMs:7000},{startMs:6000,endMs:8000}],[{startMs:8000,endMs:8000}]]){
    assert.throws(()=>command(stoCorrectionDraft({...basis,intervals})));
  }
});
test('self actor, stale basis or exhausted revision cannot construct owner correction',()=>{
  assert.throws(()=>makeStoCorrectionCommand({...context,actorId:scope.employeeId},snapshot,101,changed,'Причина',true,id(5)));
  assert.throws(()=>makeStoCorrectionCommand({...context,mode:'self'},snapshot,101,changed,'Причина',true,id(5)));
  assert.throws(()=>makeStoCorrectionCommand(context,snapshot,30100,changed,'Причина',true,id(5)));
  assert.throws(()=>makeStoCorrectionCommand(context,{...snapshot,value:{...basis,revision:10000}},101,changed,'Причина',true,id(5)));
  assert.throws(()=>makeStoTimeCommand(context,{value:summary,receivedAt:100},101,'start',id(5)));
});
test('shared coordinator blocks another command, freezes correction and retries identical payload',()=>{
  const c=new StoTimeCommandCoordinator(),draft=changed.map(x=>({...x}));
  const first=c.beginCorrection(context,snapshot,101,draft,'Причина',true,id(5));
  draft[0].start='other';
  assert.equal(first.command.intervals[0].startMs,3000);
  assert.ok(Object.isFrozen(first.command.intervals[0]));
  assert.throws(()=>c.beginCorrection(context,snapshot,101,changed,'Другая',true,id(6)));
  c.uncertain(first.attempt);
  assert.throws(()=>c.retry({...context,sessionEpoch:'session-2'}));
  const retry=c.retry(context);
  assert.equal(retry.command,first.command);
  assert.equal(c.settle(first.attempt,{requestId:id(5),revision:4,recordedAtMs:11000,replayed:true}),false);
  assert.equal(c.settle(retry.attempt,{requestId:id(5),revision:4,recordedAtMs:11000,replayed:true}),true);
});
test('confirmed correction reconciles only against fresh server summary with adequate revision',()=>{
  const c=new StoTimeCommandCoordinator();
  const a=c.beginCorrection(context,snapshot,101,changed,'Причина',true,id(5));
  assert.equal(c.reconcile(context,{value:summary,receivedAt:100},101),false);
  assert.equal(c.settle(a.attempt,{requestId:id(5),revision:4,recordedAtMs:11000,replayed:false}),true);
  assert.equal(c.reconcile(context,{value:summary,receivedAt:100},101),false);
  assert.equal(c.reconcile(context,{value:{...summary,revision:4,corrections:1,recordedClosedMs:4000},receivedAt:102},103),true);
  assert.equal(c.snapshot(),null);
});
