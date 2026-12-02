import test from 'node:test';
import assert from 'node:assert/strict';
import {MasterNextWorkDiscovery,sameSelection} from '../../web/src/screens/masterNextWorkDiscovery.ts';
import {MasterNextWorkRoot} from '../../web/src/screens/masterNextWorkRoot.ts';
import {MasterNextWorkCompletionSource} from '../../web/src/screens/masterNextWorkCompletionSource.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const selected={orderId:id(2),generation:1};
const base=Date.parse('2026-12-02T12:00:00Z');
const detail={id:id(2),you:'performer',status:'completed',performer:{id:id(1)},completedAt:'2026-12-02T11:59:00Z',unilateralClosure:null};
const consent={kind:'current',enabled:true,effective:true,revision:1,termsVersion:'v1',acceptedTermsVersion:'v1',canEnable:true};
function fixture(read:()=>Promise<unknown>=async()=>detail,readConsent:()=>Promise<unknown>=async()=>consent){
  let live=true,w=base,m=1;const calls:string[]=[];
  const root=new MasterNextWorkRoot({live:()=>live,readConsent:()=>{calls.push('consent');return readConsent();},
    readHint:async b=>{calls.push('hint:'+b.completedOrderId);return {kind:'existing_invite',expiresAtMs:base+2000};},
    wall:()=>w,mono:()=>m},{enabled:true,maxAgeMs:1000,clockSkewBoundMs:0});
  const g=root.bind(id(1),'marker');assert.ok(g);
  const source=new MasterNextWorkCompletionSource({live:(x,order)=>root.isConsentCurrent(x)&&live&&order===id(2),
    readOrder:()=>{calls.push('detail');return read();},wall:()=>w,mono:()=>m},1500);
  return {root,g,calls,discovery:new MasterNextWorkDiscovery(root,source),live:(b:boolean)=>{live=b;},
    time:(n:number)=>{w+=n;m+=n;}};
}
test('one explicit discovery verifies selected completion, consent and hint in order',async()=>{
  const f=fixture();assert.deepEqual(f.calls,[]);
  const h=await f.discovery.discover(f.g,selected,()=>true);assert.ok(h);
  assert.deepEqual(f.calls,['detail','consent','hint:'+id(2)]);assert.equal(f.discovery.isCurrent(h),true);
  f.time(1000);assert.equal(f.discovery.isCurrent(h),false);
});
test('unconfirmed completion stops before consent and hint',async()=>{
  const f=fixture(async()=>({...detail,status:'working'}));
  assert.equal(await f.discovery.discover(f.g,selected,()=>true),null);assert.deepEqual(f.calls,['detail']);
});
test('withdrawal fence during detail read prevents subsequent requests',async()=>{
  let resolve!:(x:unknown)=>void;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const pending=f.discovery.discover(f.g,selected,()=>true);f.root.workspace.revokeHint();resolve(detail);
  assert.equal(await pending,null);assert.deepEqual(f.calls,['detail']);
});
test('shared workspace does not start consent during detail request',async()=>{
  let resolve!:(x:unknown)=>void,called=0;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const pending=f.discovery.discover(f.g,selected,()=>true);
  await f.root.workspace.runConsent(f.g,()=>true,async()=>{called++;return consent;});
  assert.equal(called,0);resolve(detail);assert.ok(await pending);
});
test('invalidation and same selection ABA do not release an in-flight request early',async()=>{
  let resolve!:(x:unknown)=>void;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const p=f.discovery.discover(f.g,selected,()=>true);f.discovery.invalidate();
  assert.equal(await f.discovery.discover(f.g,{...selected,generation:3},()=>true),null);
  resolve(detail);assert.equal(await p,null);assert.deepEqual(f.calls,['detail']);
});
test('selection generation changes during consent prevent hint request',async()=>{
  let resolve!:(x:unknown)=>void,entered!:(x:void)=>void;
  const ready=new Promise<void>(r=>{entered=r;});
  const f=fixture(undefined,()=>new Promise(r=>{resolve=r;entered();}));
  let current=selected;
  const p=f.discovery.discover(f.g,selected,()=>sameSelection(selected,current));
  await ready;current={...selected,generation:2};resolve(consent);
  assert.equal(await p,null);assert.deepEqual(f.calls,['detail','consent']);
});
test('current guard loss retires hint permanently',async()=>{
  const f=fixture();let live=true;
  const h=await f.discovery.discover(f.g,selected,()=>live);assert.ok(h);
  live=false;assert.equal(f.discovery.isCurrent(h),false);live=true;assert.equal(f.discovery.isCurrent(h),false);
});
test('unknown or false selection makes no network calls',async()=>{
  const f=fixture();assert.equal(await f.discovery.discover(f.g,{...selected,generation:-1},()=>true),null);
  assert.equal(await f.discovery.discover(f.g,selected,()=>false),null);assert.deepEqual(f.calls,[]);
});
