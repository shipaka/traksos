import test from 'node:test';
import assert from 'node:assert/strict';
import {MasterNextWorkCabinetRoot,selectedOrderFromHash,type ParentMasterScope} from '../../web/src/screens/masterNextWorkCabinetRoot.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const identity={id:id(1),roles:['master'],performer:{kind:'master'}};
const base=Date.parse('2026-12-02T12:00:00Z');
const detail={id:id(2),you:'performer',status:'completed',performer:{id:id(1)},completedAt:'2026-12-02T11:59:00Z',unilateralClosure:null};
const consent={kind:'current',enabled:true,effective:true,revision:1,termsVersion:'v1',acceptedTermsVersion:'v1',canEnable:true};
function fixture(readMe:()=>Promise<unknown>=async()=>identity){
  let scope:ParentMasterScope|null={actorId:id(1),generation:1,mode:'performer',production:true,enabled:true};
  let token:string|null='memory-only',route:string|null=id(2),foreground=true,online=true,sandbox=false;
  const calls:string[]=[];
  const root=new MasterNextWorkCabinetRoot({
    scope:()=>scope,token:()=>token,selectedOrder:()=>route,foreground:()=>foreground,online:()=>online,outsideSandbox:()=>!sandbox,
    readMe:()=>{calls.push('me');return readMe();},readOrder:async i=>{calls.push('detail:'+i);return detail;},
    readConsent:async()=>{calls.push('consent');return consent;},readHint:async b=>{calls.push('hint:'+b.completedOrderId);
      return {kind:'existing_invite',expiresAtMs:base+2000};},wall:()=>base,mono:()=>1
  },{enabled:true,maxAgeMs:1000,clockSkewBoundMs:0,completionMaxAgeMs:1500});
  return {root,calls,scope:(s:ParentMasterScope|null)=>{scope=s;},token:(t:string|null)=>{token=t;},
    route:(r:string|null)=>{route=r;},foreground:(b:boolean)=>{foreground=b;},online:(b:boolean)=>{online=b;},sandbox:(b:boolean)=>{sandbox=b;}};
}
test('exact canonical hash selection only',()=>{
  assert.equal(selectedOrderFromHash('#/order/'+id(2)+'?chat=1'),id(2));
  for(const s of ['#/work/jobs','#/order/'+id(2)+'/extra','#/admin/test-center/order/'+id(2),'#/order/123','#/order/'+id(2).toUpperCase()+'x'])
    assert.equal(selectedOrderFromHash(s),null);
});
test('fresh identity and explicit discovery compose canonical requests',async()=>{
  const f=fixture();assert.deepEqual(f.calls,[]);
  assert.equal(await f.root.activate(),true);const v=f.root.view();assert.ok(v.grant);assert.ok(v.selection);
  assert.notEqual(v.grant.sessionMarker,'memory-only');assert.deepEqual(f.calls,['me']);
  const s=v.selection,g=v.grant;
  const hint=await f.root.discovery.discover(g,s,()=>f.root.isSelected(s));
  assert.ok(hint);assert.equal(f.root.discovery.isCurrent(hint),true);
  assert.deepEqual(f.calls,['me','detail:'+id(2),'consent','hint:'+id(2)]);
});
test('offline cached identity, staff preview, wrong user and unsupported performer rejected',async()=>{
  for(const raw of [null,{...identity,performer:null},{...identity,id:id(3)},
    {...identity,roles:['master','admin']},{...identity,performer:{kind:'tow'}}]){
    const f=fixture(async()=>raw);assert.equal(await f.root.activate(),false);assert.equal(f.root.view().grant,null);
  }
  const f=fixture();f.online(false);assert.equal(await f.root.activate(),false);f.online(true);f.sandbox(true);
  assert.equal(await f.root.activate(),false);assert.deepEqual(f.calls,[]);
});
test('late identity cannot bind after logout and return to same bearer',async()=>{
  let resolve!:(x:unknown)=>void;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const pending=f.root.activate();f.token(null);f.root.invalidate();f.token('memory-only');
  assert.equal(await f.root.activate(),false);resolve(identity);assert.equal(await pending,false);
  assert.equal(f.root.view().grant,null);assert.deepEqual(f.calls,['me']);
});
test('role generation transition retires old scope, no cached restoration',async()=>{
  const f=fixture();await f.root.activate();const first=f.root.view().grant;assert.ok(first);
  f.scope({actorId:id(1),generation:2,mode:'client',production:true,enabled:true});f.root.reconcile();
  f.scope({actorId:id(1),generation:3,mode:'performer',production:true,enabled:true});
  assert.equal(f.root.view().grant,null);assert.equal(f.root.root.isConsentCurrent(first),false);
  assert.equal(await f.root.activate(),true);assert.notEqual(f.root.view().grant?.generation,first.generation);
});
test('selected order event invalidates hint and requires explicit re-selection',async()=>{
  const f=fixture();await f.root.activate();const v=f.root.view();assert.ok(v.grant);assert.ok(v.selection);
  const s=v.selection,g=v.grant;
  const h=await f.root.discovery.discover(g,s,()=>f.root.isSelected(s));assert.ok(h);
  f.root.onServerEvent({type:'order',orderId:id(3)});assert.equal(f.root.discovery.isCurrent(h),true);
  f.root.onServerEvent({type:'payment',orderId:id(2)});assert.equal(f.root.view().selection,null);
  assert.equal(f.root.discovery.isCurrent(h),false);
  const next=f.root.selectCurrent();assert.ok(next);assert.notEqual(next.generation,s.generation);
  assert.equal(f.root.isSelected(s),false);assert.equal(f.root.isSelected(next),true);
  assert.equal(f.calls.length,4);
});
test('route changes while identity pending never implicitly select the new order',async()=>{
  let resolve!:(x:unknown)=>void;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));const win=new EventTarget(),doc=new EventTarget();
  const detach=f.root.attach(win,doc,()=>()=>{});
  const pending=f.root.activate();f.route(id(3));win.dispatchEvent(new Event('hashchange'));
  resolve(identity);assert.equal(await pending,true);assert.equal(f.root.view().selection,null);
  assert.equal(f.root.selectCurrent()?.orderId,id(3));detach();
});
test('auth, page visibility and offline events retire root without requests',async()=>{
  const f=fixture(),win=new EventTarget(),doc=new EventTarget();let unsubscribed=false;
  const detach=f.root.attach(win,doc,()=>()=>{unsubscribed=true;});
  await f.root.activate();win.dispatchEvent(new Event('traksos-auth-external-change'));assert.equal(f.root.view().grant,null);
  await f.root.activate();f.foreground(false);doc.dispatchEvent(new Event('visibilitychange'));assert.equal(f.root.view().grant,null);
  f.foreground(true);await f.root.activate();win.dispatchEvent(new Event('offline'));assert.equal(f.root.view().grant,null);
  assert.deepEqual(f.calls,['me','me','me']);detach();assert.equal(unsubscribed,true);
});
test('subscriber cannot reenter activation before physical request starts',async()=>{
  const f=fixture();let duplicate:Promise<boolean>|undefined;
  const stop=f.root.subscribe(()=>{if(!duplicate)duplicate=f.root.activate();});
  assert.equal(await f.root.activate(),true);assert.equal(await duplicate,false);
  assert.deepEqual(f.calls,['me']);stop();
});
test('returned selection and grant are detached copies',async()=>{
  const f=fixture();await f.root.activate();const v=f.root.view();assert.ok(v.grant);assert.ok(v.selection);
  v.grant.actorId=id(3);v.selection.orderId=id(3);
  assert.equal(f.root.view().grant?.actorId,id(1));assert.equal(f.root.view().selection?.orderId,id(2));
});

test('no selection affordance outside a concrete order route',async()=>{
  const f=fixture();f.route(null);await f.root.activate();assert.ok(f.root.view().grant);
  assert.equal(f.root.canSelectCurrent(),false);assert.equal(f.root.selectCurrent(),null);
  f.route(id(2));assert.equal(f.root.canSelectCurrent(),true);assert.ok(f.root.selectCurrent());
});
