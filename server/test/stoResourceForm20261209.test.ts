import test from 'node:test';
import assert from 'node:assert/strict';
import {canObserveBay,isObservationState,assignableBookings,canAssignWorker,validBayLabel,isUnchangedShift} from '../../web/src/screens/stoResourceForm20261209.ts';
test('explicit observation state and conflict gate',()=>{
  assert.equal(isObservationState(''),false);assert.equal(isObservationState('free'),true);
  assert.equal(canObserveBay({state:'conflict',observedAt:null,observationId:null}),false);
  assert.equal(canObserveBay({state:'unknown',observedAt:100,observationId:null}),false);
  assert.equal(canObserveBay({state:'unknown',observedAt:null,observationId:null}),true);
});
test('joint assignment excludes ready and unqualified workers',()=>{
  assert.deepEqual(assignableBookings([{id:'a',status:'ready'},{id:'b',status:'in_work'}]).map(b=>b.id),['b']);
  assert.equal(canAssignWorker({kinds:[]},'engine'),false);
  assert.equal(canAssignWorker({kinds:['engine']},''),false);
  assert.equal(canAssignWorker({kinds:['engine']},'engine'),true);
});
test('reject blank or oversized bay labels',()=>{
  assert.equal(validBayLabel('  '),false);assert.equal(validBayLabel('Пост 1'),true);
  assert.equal(validBayLabel('x'.repeat(121)),false);
});
test('shift no-op compares normalized intervals and state',()=>{
  const day={state:'work' as const,intervals:[{fromMinute:540,untilMinute:1440}]};
  assert.equal(isUnchangedShift(day,'work',[{from:'09:00',until:'24:00'}]),true);
  assert.equal(isUnchangedShift(day,'work',[{from:'10:00',until:'24:00'}]),false);
  assert.equal(isUnchangedShift(day,'work',[{from:'invalid',until:'24:00'}]),false);
  assert.equal(isUnchangedShift(day,'off',[]),false);
  assert.equal(isUnchangedShift({state:'off',intervals:[]},'off',[]),true);
});
