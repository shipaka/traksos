import test from 'node:test';
import assert from 'node:assert/strict';
import {planStoRecoveryStorage} from '../../web/src/screens/stoEmployeeTimeRecoveryStore.ts';
import type {StoRecoverySealed} from '../../web/src/screens/stoEmployeeTimeRecovery.ts';

const slot='opaque-session-slot-1',other='opaque-session-slot-2';
const a:StoRecoverySealed={version:1,iv:'a'.repeat(24),ciphertext:'b'.repeat(64)};
const b:StoRecoverySealed={version:1,iv:'c'.repeat(24),ciphertext:'d'.repeat(64)};
const initial=()=>planStoRecoveryStorage(slot,undefined,{kind:'initialize'}).row!;
test('missing session is not an empty active session',()=>{
  for(const op of [{kind:'read' as const},{kind:'reserve' as const,sealed:a},{kind:'remove' as const,sealed:a},{kind:'revoke' as const}])
    assert.throws(()=>planStoRecoveryStorage(slot,undefined,op));
  const row=initial();
  assert.equal(planStoRecoveryStorage(slot,row,{kind:'read'}).value,null);
});
test('explicit initialization never overwrites an existing slot',()=>{
  const row=initial();
  assert.throws(()=>planStoRecoveryStorage(slot,row,{kind:'initialize'}));
  assert.throws(()=>planStoRecoveryStorage(other,row,{kind:'initialize'}));
  assert.throws(()=>planStoRecoveryStorage('bad',undefined,{kind:'initialize'}));
});
test('reserve atomically preserves first ciphertext and never replaces it',()=>{
  const first=planStoRecoveryStorage(slot,initial(),{kind:'reserve',sealed:a});
  assert.deepEqual(first.value,a);
  const second=planStoRecoveryStorage(slot,first.row,{kind:'reserve',sealed:b});
  assert.deepEqual(second,{value:a});
  assert.deepEqual(planStoRecoveryStorage(slot,first.row,{kind:'read'}).value,a);
});
test('exact sealed compare-and-delete preserves any different ciphertext',()=>{
  const row=planStoRecoveryStorage(slot,initial(),{kind:'reserve',sealed:a}).row!;
  assert.deepEqual(planStoRecoveryStorage(slot,row,{kind:'remove',sealed:b}),{value:false});
  assert.deepEqual(planStoRecoveryStorage(slot,row,{kind:'remove',sealed:{...a,iv:b.iv}}),{value:false});
  const removed=planStoRecoveryStorage(slot,row,{kind:'remove',sealed:a});
  assert.equal(removed.value,true);
  assert.equal(removed.row?.pending,null);
  assert.deepEqual(planStoRecoveryStorage(slot,removed.row,{kind:'remove',sealed:a}),{value:false});
});
test('revoke erases ciphertext and leaves an irreversible marker',()=>{
  const row=planStoRecoveryStorage(slot,initial(),{kind:'reserve',sealed:a}).row!;
  const revoked=planStoRecoveryStorage(slot,row,{kind:'revoke'});
  assert.deepEqual(revoked.row,{version:1,slot,state:'revoked',pending:null});
  assert.deepEqual(planStoRecoveryStorage(slot,revoked.row,{kind:'revoke'}),{value:true});
  for(const op of [{kind:'read' as const},{kind:'initialize' as const},{kind:'reserve' as const,sealed:b},{kind:'remove' as const,sealed:a}])
    assert.throws(()=>planStoRecoveryStorage(slot,revoked.row,op));
});
test('corrupt rows and wrong slot fail closed without replacement',()=>{
  for(const row of [null,{...initial(),version:2},{...initial(),slot:other},
    {...initial(),state:'revoked',pending:a},{...initial(),pending:{version:1,iv:'bad',ciphertext:'bad'}},
    {...initial(),rawCommand:'private'}])
    for(const op of [{kind:'read' as const},{kind:'reserve' as const,sealed:a},{kind:'revoke' as const}])
      assert.throws(()=>planStoRecoveryStorage(slot,row,op));
});
test('sealed shape is strict; raw command or token cannot be stored',()=>{
  for(const sealed of [{...a,reason:'private'},{...a,token:'secret'},{...a,iv:'g'.repeat(24)},
    {...a,ciphertext:'b'.repeat(8194)},{...a,ciphertext:'b'.repeat(33)}])
    assert.throws(()=>planStoRecoveryStorage(slot,initial(),{kind:'reserve',sealed}));
});
