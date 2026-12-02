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

const snapshot={kind:'current',enabled:false,effective:false,revision:0,termsVersion:'v1',acceptedTermsVersion:null,canEnable:true};
test('write revokes existing hint and blocks new hint until explicit strict readback',async()=>{
  const root=new MasterNextWorkWorkspaceGate();root.bind(g);root.installHint(g,h);
  const old=root.captureHintFence();
  await root.runConsentWrite(g,()=>true,async()=>({kind:'saved'}));
  assert.equal(root.needsConsentReadback(),true);assert.equal(root.hintAllowed(h),false);assert.equal(old(),false);
  assert.equal(root.installHint(g,{...h,generation:2}),false);
  let discovery=0;
  assert.equal(await root.discoverHint(g,()=>true,async()=>{discovery++;return 1;},()=>null),null);
  assert.equal(discovery,0);
  await root.runConsent(g,()=>true,async()=>snapshot);assert.equal(root.needsConsentReadback(),true);
  await root.runConsentRead(g,()=>true,async()=>({...snapshot,extra:true}));assert.equal(root.needsConsentReadback(),true);
  assert.deepEqual(await root.runConsentRead(g,()=>true,async()=>snapshot),snapshot);
  assert.equal(root.needsConsentReadback(),false);assert.equal(old(),false);
  assert.equal(root.installHint(g,{...h,generation:2}),true);
});
test('uncertain write cannot be retried before readback',async()=>{
  const root=new MasterNextWorkWorkspaceGate();root.bind(g);let calls=0;
  await root.runConsentWrite(g,()=>true,async()=>{calls++;throw Error('network');});
  await root.runConsentWrite(g,()=>true,async()=>{calls++;return true;});
  assert.equal(calls,1);assert.equal(root.needsConsentReadback(),true);
});
test('readback fence survives scope replacement and rejects late old response',async()=>{
  const root=new MasterNextWorkWorkspaceGate();root.bind(g);
  await root.runConsentWrite(g,()=>true,async()=>({kind:'conflict'}));
  let finish!:(x:unknown)=>void;
  const read=root.runConsentRead(g,()=>true,()=>new Promise(r=>{finish=r;}));
  root.invalidate();const next={...g,generation:2};root.bind(next);finish(snapshot);
  assert.deepEqual(await read,{kind:'unknown'});assert.equal(root.needsConsentReadback(),true);
  await root.runConsentRead(next,()=>true,async()=>snapshot);assert.equal(root.needsConsentReadback(),false);
});
test('write attempt during earlier read prevents stale readback from clearing fence',async()=>{
  const root=new MasterNextWorkWorkspaceGate();root.bind(g);
  let finish!:(x:unknown)=>void,calls=0;
  const read=root.runConsentRead(g,()=>true,()=>new Promise(r=>{finish=r;}));
  await root.runConsentWrite(g,()=>true,async()=>{calls++;return true;});
  finish(snapshot);assert.deepEqual(await read,{kind:'unknown'});assert.equal(calls,0);
  assert.equal(root.needsConsentReadback(),true);
  await root.runConsentRead(g,()=>true,async()=>snapshot);assert.equal(root.needsConsentReadback(),false);
});
test('late readback beyond caller freshness or live scope cannot release barrier',async()=>{
  const root=new MasterNextWorkWorkspaceGate();root.bind(g);
  await root.runConsentWrite(g,()=>true,async()=>({kind:'unknown'}));let live=true;
  await root.runConsentRead(g,()=>live,async()=>{live=false;return snapshot;});
  assert.equal(root.needsConsentReadback(),true);
});
