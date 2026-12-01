import test from 'node:test';
import assert from 'node:assert/strict';
import {StoTimeCommandCoordinator,makeStoTimeCommand,decodeStoTimeAck,stoTimeActions,type StoTimeSnapshot}
  from '../../web/src/screens/stoEmployeeTimeCommand.ts';
import type {StoTimeView} from '../../web/src/screens/stoEmployeeTimeView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const context={...scope,actorId:id(2),sessionEpoch:'session-1',authorityEpoch:'grant-1'};
const empty:StoTimeView={...scope,revision:0,state:'not_started',recordedClosedMs:0,
  activeSinceMs:null,startedAtMs:null,finishedAtMs:null,corrections:0};
const working:StoTimeView={...empty,revision:1,state:'working',startedAtMs:100,activeSinceMs:100};
const s=(value=empty):StoTimeSnapshot=>({value,receivedAt:100});
const ack={requestId:id(4),revision:1,recordedAtMs:100,replayed:false};
test('self-work action controls match exact state and revision',()=>{
  assert.deepEqual(stoTimeActions(empty),['start']);
  assert.deepEqual(stoTimeActions(working),['pause','finish']);
  assert.deepEqual(stoTimeActions({...working,state:'paused'}),['resume','finish']);
  assert.deepEqual(stoTimeActions({...working,state:'finished'}),[]);
  assert.deepEqual(stoTimeActions({...working,revision:10000}),[]);
  assert.deepEqual(makeStoTimeCommand(context,s(),101,'start',id(4)),
    {...scope,action:'start',requestId:id(4),expectedRevision:0});
  assert.throws(()=>makeStoTimeCommand(context,s(),'101' as never,'start',id(4)));
  assert.throws(()=>makeStoTimeCommand(context,s(),101,'pause',id(4)));
});
test('foreign actor, scope, expired snapshot and bad request id are rejected',()=>{
  assert.throws(()=>makeStoTimeCommand({...context,actorId:id(9)},s(),101,'start',id(4)));
  assert.throws(()=>makeStoTimeCommand({...context,bookingId:id(9)},s(),101,'start',id(4)));
  assert.throws(()=>makeStoTimeCommand(context,s(),30100,'start',id(4)));
  assert.throws(()=>makeStoTimeCommand(context,s(),101,'start','bad'));
});
test('strict acknowledgement does not accept a wrong request, revision, or extra fields',()=>{
  assert.deepEqual(decodeStoTimeAck(ack,makeStoTimeCommand(context,s(),101,'start',id(4))),ack);
  for(const a of [{...ack,requestId:id(9)},{...ack,revision:2},{...ack,recordedAtMs:-1},
      {...ack,replayed:'true'},{...ack,status:'working'}])
    assert.throws(()=>decodeStoTimeAck(a,makeStoTimeCommand(context,s(),101,'start',id(4))));
});
test('one outstanding command, even from a second card or booking',()=>{
  const c=new StoTimeCommandCoordinator();
  c.begin(context,s(),101,'start',id(4));
  assert.throws(()=>c.begin(context,s(),102,'start',id(5)));
  const other={...context,bookingId:id(9)};
  assert.throws(()=>c.begin(other,s({...empty,bookingId:id(9)}),102,'start',id(6)));
  assert.throws(()=>c.retry(context));
});
test('uncertain retry retains exact command; changed scope and epochs cannot replay',()=>{
  const c=new StoTimeCommandCoordinator(),first=c.begin(context,s(),101,'start',id(4));
  c.uncertain(first.attempt);
  for(const next of [{...context,sessionEpoch:'session-2'},{...context,authorityEpoch:'grant-2'},
    {...context,bookingId:id(9)}])assert.throws(()=>c.retry(next));
  const retry=c.retry(context);
  assert.equal(retry.command,first.command);
  assert.notEqual(retry.attempt,first.attempt);
  assert.equal(c.settle(first.attempt,ack),false);
  assert.equal(c.settle(retry.attempt,{...ack,replayed:true}),true);
});
test('unknown outcome cannot be resolved by visible state or malformed ack',()=>{
  const c=new StoTimeCommandCoordinator(),a=c.begin(context,s(),101,'start',id(4));
  assert.equal(c.settle(a.attempt,{...ack,revision:9}),false);
  assert.equal(c.snapshot()?.phase,'uncertain');
  assert.equal(c.reconcile(context,s(working),101),false);
  assert.throws(()=>c.begin(context,s(working),101,'pause',id(5)));
});
test('confirmed command requires fresh server projection at or after acknowledged revision',()=>{
  const c=new StoTimeCommandCoordinator(),a=c.begin(context,s(),101,'start',id(4));
  let updates=0;const unsubscribe=c.subscribe(()=>updates++);
  assert.equal(c.settle(a.attempt,ack),true);
  assert.equal(c.reconcile(context,s(),101),false);
  assert.equal(c.reconcile(context,s(working),30100),false);
  assert.equal(c.reconcile({...context,sessionEpoch:'session-2'},s(working),101),false);
  assert.equal(c.reconcile(context,s(working),101),true);
  assert.equal(c.snapshot(),null);
  assert.equal(updates,2);unsubscribe();
  assert.equal(c.begin(context,s(working),102,'pause',id(5)).command.expectedRevision,1);
});
