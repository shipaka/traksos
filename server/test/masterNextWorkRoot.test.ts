import test from 'node:test';
import assert from 'node:assert/strict';
import {MasterNextWorkRoot} from '../../web/src/screens/masterNextWorkRoot.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const consent={kind:'current',enabled:true,effective:true,revision:1,termsVersion:'v1',acceptedTermsVersion:'v1',canEnable:true};
const hint={kind:'existing_invite',expiresAtMs:2000};
function harness(opts:{consent?:unknown;hint?:unknown;defer?:boolean}={}){
  let w=1000,m=10,live=true,resolve:((x:unknown)=>void)|undefined;
  const calls:unknown[]=[];
  const root=new MasterNextWorkRoot({live:()=>live,readConsent:async()=>{calls.push('consent');
    if(opts.defer)return new Promise(r=>{resolve=r;});return opts.consent??consent;},
    readHint:async b=>{calls.push(b);return opts.hint??hint;},wall:()=>w,mono:()=>m},
    {enabled:true,maxAgeMs:500,clockSkewBoundMs:100});
  return {root,calls,setTime:(a:number,b:number)=>{w=a;m=b;},setLive:(x:boolean)=>{live=x;},
    finish:(x:unknown)=>{assert.ok(resolve);resolve(x);}};
}
test('explicit authenticated discovery and bounded local lease',async()=>{
  const h=harness();assert.equal(await h.root.discover(id(2),()=>true),null);
  const g=h.root.bind(id(1),'local');assert.ok(g);assert.equal(h.root.isConsentCurrent(g),true);
  const grant=await h.root.discover(id(2),()=>true);assert.ok(grant);
  assert.deepEqual(h.calls,['consent',{completedOrderId:id(2)}]);assert.equal(h.root.isHintCurrent(grant),true);
  h.setTime(1500,510);assert.equal(h.root.isHintCurrent(grant),false);
});
test('inactive consent or malformed hint never issues local grant',async()=>{
  for(const opts of [{consent:{...consent,effective:false,canEnable:false}},{hint:{...hint,orderId:id(3)}},
    {hint:{kind:'existing_invite',expiresAtMs:1100}}]){
    const h=harness(opts);h.root.bind(id(1),'local');assert.equal(await h.root.discover(id(2),()=>true),null);
  }
});
test('scope invalidation prevents late discovery and preserves in-flight fence',async()=>{
  const h=harness({defer:true});const g=h.root.bind(id(1),'local');assert.ok(g);
  const task=h.root.discover(id(2),()=>true);h.root.invalidate();const next=h.root.bind(id(1),'local');assert.ok(next);
  assert.equal(h.root.isConsentCurrent(g),false);assert.equal(await h.root.discover(id(2),()=>true),null);
  h.finish(consent);assert.equal(await task,null);assert.deepEqual(h.calls,['consent']);
});
test('hint revocation during discovery cannot restore grant',async()=>{
  const h=harness({defer:true});h.root.bind(id(1),'local');const task=h.root.discover(id(2),()=>true);
  h.root.workspace.revokeHint();h.finish(consent);assert.equal(await task,null);
  assert.deepEqual(h.calls,['consent']);
});
test('root events invalidate even with no visible panels',()=>{
  const h=harness(),win=new EventTarget(),doc=new EventTarget();let foreground=true;
  const detach=h.root.attach(win,doc,()=>foreground);
  const g=h.root.bind(id(1),'local');assert.ok(g);
  win.dispatchEvent(new Event('traksos-auth-session-change'));assert.equal(h.root.isConsentCurrent(g),false);
  const next=h.root.bind(id(1),'local');assert.ok(next);foreground=false;
  doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.root.isConsentCurrent(next),false);
  detach();
});

test('current completion fence prevents network and invalidates lease when completion changes',async()=>{
  const h=harness();h.root.bind(id(1),'local');let current=false;
  assert.equal(await h.root.discover(id(2),()=>current),null);assert.deepEqual(h.calls,[]);
  current=true;const grant=await h.root.discover(id(2),()=>current);assert.ok(grant);
  current=false;assert.equal(h.root.isHintCurrent(grant),false);
  current=true;assert.equal(h.root.isHintCurrent(grant),false);
});
test('completion change during consent read prevents second request',async()=>{
  const h=harness({defer:true});h.root.bind(id(1),'local');let current=true;
  const task=h.root.discover(id(2),()=>current);current=false;h.finish(consent);
  assert.equal(await task,null);assert.deepEqual(h.calls,['consent']);
});
