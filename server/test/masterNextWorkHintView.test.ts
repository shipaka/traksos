import test from 'node:test';
import assert from 'node:assert/strict';
import {MasterNextWorkHintView,type MasterHintGrant,type MasterHintViewPolicy} from '../../web/src/screens/masterNextWorkHintView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const grant:MasterHintGrant={enabled:true,masterId:id(1),completedOrderId:id(2),generation:1,sessionMarker:'local-session-1'};
function harness(opts:{policy?:Partial<MasterHintViewPolicy>;result?:unknown;defer?:boolean;fail?:boolean}={}){
  let g:MasterHintGrant|null={...grant},foreground=true,online=true,wall=1000,monotonic=10;
  let resolve:((x:unknown)=>void)|undefined;
  const calls:unknown[]=[];
  const svc=new MasterNextWorkHintView({grant:()=>g,foreground:()=>foreground,online:()=>online,
    wallNow:()=>wall,monotonicNow:()=>monotonic,async read(body){
      calls.push(body);if(opts.fail)throw new Error('network');
      if(opts.defer)return new Promise<unknown>(r=>{resolve=r;});
      return opts.result===undefined?{kind:'existing_invite',expiresAtMs:5000}:opts.result;
    }},{enabled:true,clockSkewBoundMs:100,maxVisibleMs:1000,...opts.policy});
  return {svc,calls,setGrant:(x:MasterHintGrant|null)=>{g=x;},
    setForeground:(x:boolean)=>{foreground=x;},setOnline:(x:boolean)=>{online=x;},
    setTime:(w:number,m:number)=>{wall=w;monotonic=m;},finish:(x:unknown)=>{assert.ok(resolve);resolve(x);}};
}
test('disabled, invalid clock policy, missing grant or offline never request',async()=>{
  for(const policy of [{enabled:false},{clockSkewBoundMs:-1},{maxVisibleMs:0},{maxVisibleMs:60001}]){
    const h=harness({policy});assert.equal(await h.svc.load(),'hidden');assert.equal(h.calls.length,0);
  }
  for(const change of [(h:ReturnType<typeof harness>)=>h.setGrant(null),
    (h:ReturnType<typeof harness>)=>h.setForeground(false),(h:ReturnType<typeof harness>)=>h.setOnline(false)]){
    const h=harness();change(h);assert.equal(await h.svc.load(),'hidden');assert.equal(h.calls.length,0);
  }
});
test('explicit read sends only completed order and displays generic hint within duration',async()=>{
  const h=harness();assert.equal(h.svc.state(),'hidden');assert.equal(h.calls.length,0);
  assert.equal(await h.svc.load(),'existing_invite');assert.deepEqual(h.calls,[{completedOrderId:id(2)}]);
  h.setTime(1999,1009);assert.equal(h.svc.state(),'existing_invite');
  h.setTime(2000,1010);assert.equal(h.svc.state(),'hidden');
});
test('strict DTO rejects hidden, extra fields, invalid times and expiry within skew bound',async()=>{
  for(const result of [{kind:'hidden'},{kind:'existing_invite',expiresAtMs:5000,orderId:id(3)},
    {kind:'existing_invite',expiresAtMs:'5000'},{kind:'existing_invite',expiresAtMs:1100},null]){
    const h=harness({result});assert.equal(await h.svc.load(),'hidden');assert.equal(h.svc.state(),'hidden');
  }
});
test('single in-flight request survives invalidation and stale result never displays',async()=>{
  const h=harness({defer:true});const pending=h.svc.load();
  assert.equal(h.svc.state(),'loading');assert.equal(await h.svc.load(),'loading');
  h.svc.invalidate();h.setGrant({...grant,generation:2});
  assert.equal(await h.svc.load(),'hidden');assert.equal(h.calls.length,1);
  h.finish({kind:'existing_invite',expiresAtMs:5000});assert.equal(await pending,'hidden');
  assert.equal(h.svc.state(),'hidden');
});
test('changed completion, account, session marker or generation clears current hint',async()=>{
  for(const g of [{...grant,completedOrderId:id(3)},{...grant,masterId:id(3)},
    {...grant,sessionMarker:'different'},{...grant,generation:2}]){
    const h=harness();await h.svc.load();h.setGrant(g);assert.equal(h.svc.state(),'hidden');
    h.setGrant(grant);assert.equal(h.svc.state(),'hidden');
  }
});
test('foreground and connection loss clear current result without automatic reload',async()=>{
  for(const change of [(h:ReturnType<typeof harness>,x:boolean)=>h.setForeground(x),
    (h:ReturnType<typeof harness>,x:boolean)=>h.setOnline(x)]){
    const h=harness();await h.svc.load();change(h,false);assert.equal(h.svc.state(),'hidden');
    change(h,true);assert.equal(h.svc.state(),'hidden');assert.equal(h.calls.length,1);
  }
});
test('late response, clock rollback and monotonic deadline hide hint',async()=>{
  for(const times of [[2001,1011],[999,20],[1100,9]]){
    const h=harness({defer:true});const pending=h.svc.load();h.setTime(times[0]!,times[1]!);
    h.finish({kind:'existing_invite',expiresAtMs:5000});assert.equal(await pending,'hidden');
  }
  const h=harness({result:{kind:'existing_invite',expiresAtMs:1300}});
  assert.equal(await h.svc.load(),'existing_invite');h.setTime(1100,210);assert.equal(h.svc.state(),'hidden');
});
test('transport failure never retries or exposes error details',async()=>{
  const h=harness({fail:true});assert.equal(await h.svc.load(),'hidden');
  assert.equal(h.svc.state(),'hidden');assert.equal(h.calls.length,1);
});

test('fractional performance.now elapsed time is rounded down conservatively',async()=>{
  const h=harness({defer:true});const pending=h.svc.load();h.setTime(1100,110.5);
  h.finish({kind:'existing_invite',expiresAtMs:5000});assert.equal(await pending,'existing_invite');
  h.setTime(1998,1008.5);assert.equal(h.svc.state(),'existing_invite');
  h.setTime(1999,1009.5);assert.equal(h.svc.state(),'hidden');
});
