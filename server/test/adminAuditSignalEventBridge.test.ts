import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuditSignalEventBridge,type AuditBridgePorts} from '../../web/src/screens/adminAuditSignalEventBridge.ts';
import type {AuditLifecycleSnapshot,AuditOwnerGrant} from '../../web/src/screens/adminAuditSignalLifecycle.ts';
const payload=()=>({status:'available',coverage:'mapped_actions_only',fromMs:100,toMs:200,counts:{
  role_change:{warning:1,critical:0},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:0,critical:0}},unattributedEvents:0});
function fixture(){
  let now=10,session:string|null='session',snap:AuditLifecycleSnapshot,requests=0;
  let timer:(()=>void)|null=null;
  const grant=():Omit<AuditOwnerGrant,'serial'>=>({ownerCapability:'local-marker',sessionGeneration:'session',fromMs:100,toMs:200,verifiedAtMs:now,expiresAtMs:now+100});
  const p:AuditBridgePorts={now:()=>now,environment:()=>({foreground:true,connected:true}),sessionGeneration:()=>session,
    acquire:async()=>grant(),read:async()=>{requests++;return payload();},
    schedule(fn){timer=fn;return ()=>{if(timer===fn)timer=null;};},publish(s){snap=s;}};
  const b=createAdminAuditSignalEventBridge(p);
  return {b,p,grant,read:()=>snap!,requests:()=>requests,setNow:(n:number)=>{now=n;},setSession:(s:string|null)=>{session=s;},
    fire:()=>{const t=timer;timer=null;t?.();}};
}
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
test('explicit refresh only and expiry timer clears scope',async()=>{
  const f=fixture();assert.equal(f.requests(),0);
  assert.equal(await f.b.refresh(),true);assert.ok(f.read().envelope);
  f.setNow(110);f.fire();assert.equal(f.read().current,null);
  assert.equal(f.requests(),1);
});
test('offline and background discard data and do not automatically refresh',async()=>{
  for(const [off,on] of [['offline','online'],['hidden','visible']] as const){
    const f=fixture();await f.b.refresh();f.b.event(off);assert.equal(f.read().envelope,null);
    f.b.event(on);assert.equal(f.read().current,null);assert.equal(f.requests(),1);
  }
});
test('authority response after logout cannot begin read',async()=>{
  const f=fixture(),d=deferred<ReturnType<typeof f.grant>>();
  f.p.acquire=()=>d.promise;
  const pending=f.b.refresh();f.b.event('auth-expired');d.resolve(f.grant());
  assert.equal(await pending,false);assert.equal(f.requests(),0);assert.equal(f.read().current,null);
});
test('same-tab session replacement is checked even without browser event',async()=>{
  const f=fixture(),d=deferred<unknown>();f.p.read=()=>d.promise;
  const pending=f.b.refresh();await Promise.resolve();
  f.setSession('other');d.resolve(payload());
  assert.equal(await pending,false);assert.equal(f.read().current,null);
});
test('late response cannot overwrite newer refresh',async()=>{
  const f=fixture(),d=deferred<unknown>();let calls=0;
  f.p.read=async()=>++calls===1?d.promise:payload();
  const old=f.b.refresh();await Promise.resolve();
  assert.equal(await f.b.refresh(),true);d.resolve({status:'not_available'});
  assert.equal(await old,false);assert.ok(f.read().envelope);
});
test('grant from wrong session or before request is not used',async()=>{
  const f=fixture();f.p.acquire=async()=>({...f.grant(),sessionGeneration:'other'});
  assert.equal(await f.b.refresh(),false);assert.equal(f.requests(),0);
  f.p.acquire=async()=>({...f.grant(),verifiedAtMs:9});
  assert.equal(await f.b.refresh(),false);assert.equal(f.requests(),0);
});
test('dispose clears published data and rejects pending callbacks',async()=>{
  const f=fixture(),d=deferred<unknown>();f.p.read=()=>d.promise;
  const p=f.b.refresh();await Promise.resolve();f.b.dispose();d.resolve(payload());
  assert.equal(await p,false);assert.equal(f.read().current,null);assert.equal(await f.b.refresh(),false);
});
test('network loss while awaiting response clears even when online again',async()=>{
  const f=fixture(),d=deferred<unknown>();f.p.read=()=>d.promise;
  const p=f.b.refresh();await Promise.resolve();
  f.b.event('offline');f.b.event('online');d.resolve(payload());
  assert.equal(await p,false);assert.equal(f.read().current,null);
});
