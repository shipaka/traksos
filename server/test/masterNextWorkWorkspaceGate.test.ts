import test from 'node:test';
import assert from 'node:assert/strict';
import {MasterNextWorkWorkspaceGate} from '../../web/src/screens/masterNextWorkWorkspaceGate.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const g={actorId:id(1),sessionMarker:'local',generation:1};
const h={enabled:true,masterId:id(1),completedOrderId:id(2),sessionMarker:'local',generation:1};
test('explicit root scope and independent newer hint grant required',()=>{
  const root=new MasterNextWorkWorkspaceGate();
  assert.equal(root.installHint(g,h),false);assert.equal(root.bind(g),true);
  assert.equal(root.installHint(g,{...h,masterId:id(3)}),false);
  assert.equal(root.installHint(g,h),true);assert.equal(root.hintAllowed(h),true);
  root.revokeHint();assert.equal(root.hintAllowed(h),false);assert.equal(root.installHint(g,h),false);
  assert.equal(root.installHint(g,{...h,generation:2}),true);
});
test('revocation while request in flight rejects result and preserves root single flight',async()=>{
  const root=new MasterNextWorkWorkspaceGate();root.bind(g);root.installHint(g,h);
  let resolve:((x:unknown)=>void)|undefined,calls=0;
  const task=root.runHint(h,()=>true,()=>new Promise(r=>{resolve=r;}));
  root.revokeHint();
  const next=await root.runConsent(g,()=>true,async()=>{calls++;return 'unexpected';});
  assert.deepEqual(next,{kind:'unknown'});assert.equal(calls,0);
  assert.ok(resolve);resolve({kind:'existing_invite',expiresAtMs:1000});
  assert.deepEqual(await task,{kind:'unknown'});
  assert.equal(await root.runConsent(g,()=>true,async()=>{calls++;return 'current';}),'current');
});
test('account ABA requires new scope generation; late read cannot cross it',async()=>{
  const root=new MasterNextWorkWorkspaceGate();root.bind(g);
  let resolve:((x:unknown)=>void)|undefined;
  const task=root.runConsent(g,()=>true,()=>new Promise(r=>{resolve=r;}));
  root.invalidate();assert.equal(root.bind(g),false);
  const next={...g,generation:2};assert.equal(root.bind(next),true);
  assert.deepEqual(await root.runConsent(next,()=>true,async()=>true),{kind:'unknown'});
  assert.ok(resolve);resolve('old');assert.deepEqual(await task,{kind:'unknown'});
  assert.equal(root.consentAllowed(g),false);
});
test('live predicate checked before and after without leaking errors',async()=>{
  const root=new MasterNextWorkWorkspaceGate();root.bind(g);let live=true;
  assert.deepEqual(await root.runConsent(g,()=>live,async()=>{live=false;return 'private';}),{kind:'unknown'});
  assert.deepEqual(await root.runConsent(g,()=>true,async()=>{throw Error('private');}),{kind:'unknown'});
  assert.equal(await root.runConsent(g,()=>true,async()=>42),42);
});
