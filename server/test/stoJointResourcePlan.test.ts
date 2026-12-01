import test from 'node:test';
import assert from 'node:assert/strict';
import {parseJointCommand,jointWorkPlan} from '../src/domain/stoJointResourcePlan.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const scope={organizationId:id,centerId:id,periodId:id,requestId:id};
const create={...scope,action:'create',bookingId:id,bayId:id,workerId:other,workKind:'electric',
  from:'2026-12-01T10:00:00.000Z',until:'2026-12-01T12:00:00.000Z'};
test('joint plan has exactly one canonical booking and exact shared interval',()=>{
  const c=parseJointCommand(create);
  assert.equal(c.action,'create');
  if(c.action==='cancel')throw Error('wrong command');
  assert.deepEqual(jointWorkPlan(c),{...scope,bookingId:id,workerId:other,kind:'electric',from:create.from,until:create.until});
  assert.throws(()=>parseJointCommand({...create,workerUntil:'2026-12-01T13:00:00.000Z'}));
  assert.throws(()=>parseJointCommand({...create,actorId:id}));
});
test('replacement requires exact prior pair and reason',()=>{
  assert.equal(parseJointCommand({...create,action:'replace',priorPairId:other,reason:'Перенос'}).action,'replace');
  assert.throws(()=>parseJointCommand({...create,action:'replace',reason:'Перенос'}));
  assert.throws(()=>parseJointCommand({...create,action:'replace',priorPairId:other,reason:' '}));
});
test('cancellation only of explicit scoped pair; no mixed plan fields',()=>{
  const c={...scope,action:'cancel',priorPairId:other,reason:'Смена записи'};
  assert.equal(parseJointCommand(c).action,'cancel');
  assert.throws(()=>parseJointCommand({...c,bookingId:id}));
  assert.throws(()=>parseJointCommand({...c,requestId:'retry'}));
});
test('invalid range and specialization rejected before storage',()=>{
  assert.throws(()=>parseJointCommand({...create,until:create.from}));
  assert.throws(()=>parseJointCommand({...create,until:'2026-12-03T10:00:00.000Z'}));
  assert.throws(()=>parseJointCommand({...create,workKind:'unknown'}));
});
