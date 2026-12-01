import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedStoRecoveryKey,planStoRecoveryStorage} from '../../web/src/screens/stoEmployeeTimeRecoveryStore.ts';
import {stoRecoverySessionBinding,revokeStoRecoveryIdentity,openStoRecoverySession} from '../../web/src/screens/stoEmployeeTimeRecoverySession.ts';
import type {StoRecoverySealed} from '../../web/src/screens/stoEmployeeTimeRecovery.ts';

const identity={slot:'opaque-session-slot-1',actorId:'00000000-0000-4000-8000-000000000001',sessionEpoch:'session-1'};
const sealed:StoRecoverySealed={version:1,iv:'a'.repeat(24),ciphertext:'b'.repeat(64)};
async function fixture(){
  const binding=await stoRecoverySessionBinding(identity);
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const plan=(raw:unknown,op:Parameters<typeof planStoRecoveryStorage>[3])=>planStoRecoveryStorage(identity.slot,binding,raw,op);
  return {binding,key,plan,row:plan(undefined,{kind:'initialize',key}).row!};
}
test('session binding is deterministic and separates actor, epoch and slot',async()=>{
  const digest=await stoRecoverySessionBinding(identity);
  assert.match(digest,/^[0-9a-f]{64}$/);
  assert.equal(await stoRecoverySessionBinding({...identity}),digest);
  for(const changed of [{...identity,slot:'opaque-session-slot-2'},{...identity,actorId:'00000000-0000-4000-8000-000000000002'},
    {...identity,sessionEpoch:'session-2'}])assert.notEqual(await stoRecoverySessionBinding(changed),digest);
  await assert.rejects(stoRecoverySessionBinding({...identity,sessionEpoch:''}));
});
test('atomic row retains the same key with the encrypted pending record',async()=>{
  const f=await fixture(),stored=f.plan(f.row,{kind:'reserve',sealed}).row!;
  assert.equal(f.plan(stored,{kind:'key'}).value,f.key);
  assert.deepEqual(f.plan(stored,{kind:'read'}).value,sealed);
  const removed=f.plan(stored,{kind:'remove',sealed}).row!;
  assert.equal(f.plan(removed,{kind:'key'}).value,f.key);
  assert.equal(f.plan(removed,{kind:'read'}).value,null);
});
test('key validation rejects exportable, wrong length, algorithm, and forged keys',async()=>{
  const f=await fixture();assert.equal(checkedStoRecoveryKey(f.key),f.key);
  for(const key of [
    await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']),
    await crypto.subtle.generateKey({name:'AES-GCM',length:128},false,['encrypt','decrypt']),
    await crypto.subtle.generateKey({name:'AES-CBC',length:256},false,['encrypt','decrypt']),
    await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt']),
    {type:'secret',extractable:false,algorithm:{name:'AES-GCM',length:256},usages:['encrypt','decrypt']}
  ])assert.throws(()=>checkedStoRecoveryKey(key));
});
test('wrong binding, missing key and prior schema do not allow resume or reset',async()=>{
  const f=await fixture();
  assert.throws(()=>planStoRecoveryStorage(identity.slot,'c'.repeat(64),f.row,{kind:'key'}));
  for(const row of [undefined,{...f.row,key:null},{...f.row,version:1}]){
    assert.throws(()=>f.plan(row,{kind:'key'}));
    if(row)assert.throws(()=>f.plan(row,{kind:'initialize',key:f.key}));
  }
});
test('logout with pending requires separate consent and atomically removes key and ciphertext',async()=>{
  const f=await fixture(),stored=f.plan(f.row,{kind:'reserve',sealed}).row!;
  assert.throws(()=>f.plan(stored,{kind:'revoke',discardPending:false}));
  assert.deepEqual(f.plan(stored,{kind:'read'}).value,sealed);
  const revoked=f.plan(stored,{kind:'revoke',discardPending:true}).row!;
  assert.equal(revoked.key,null);assert.equal(revoked.pending,null);assert.equal(revoked.state,'revoked');
  assert.throws(()=>f.plan(revoked,{kind:'key'}));
  assert.throws(()=>f.plan(revoked,{kind:'initialize',key:f.key}));
  assert.deepEqual(f.plan(revoked,{kind:'revoke',discardPending:false}),{value:true});
});
test('empty session can be revoked without discarding unresolved evidence',async()=>{
  const f=await fixture(),revoked=f.plan(f.row,{kind:'revoke',discardPending:false}).row!;
  assert.equal(revoked.key,null);assert.equal(revoked.state,'revoked');
});
test('invalid live lease and unconfirmed logout reject before touching storage',async()=>{
  const factory={open:()=>{throw Error('must not touch storage');}} as unknown as IDBFactory;
  const lease={...identity,isCurrent:()=>false};
  await assert.rejects(openStoRecoverySession(factory,lease,'resume-existing'),/session unavailable/);
  await assert.rejects(openStoRecoverySession(factory,lease,'provision-new'),/session unavailable/);
  await assert.rejects(revokeStoRecoveryIdentity(factory,{...lease,isCurrent:()=>true},
    {serverLogoutConfirmed:false,discardPending:true} as unknown as {serverLogoutConfirmed:true;discardPending:boolean}),/logout not confirmed/);
});
