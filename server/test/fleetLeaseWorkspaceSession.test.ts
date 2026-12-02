import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeaseWorkspaceSession,leaseWorkspaceDefaultRange} from '../../web/src/screens/fleetLeaseWorkspaceSession.ts';
import type {LeaseWorkspaceProof} from '../../web/src/screens/fleetLeaseWorkspaceTransport.ts';
import type {LeaseCalendarContext} from '../../web/src/screens/fleetLeaseCalendarView.ts';

const actorId='10000000-0000-4000-8000-000000000001';
function proof(generation:number):LeaseWorkspaceProof{
  return {actorId,sessionEpoch:'a'.repeat(64),scopeEpoch:'b'.repeat(64),generation,today:'2026-12-01',expiresAt:4000};
}
function context(p:LeaseWorkspaceProof):LeaseCalendarContext{
  return {capability:'fleet_lease_calendar_owner',actorId:p.actorId,sessionEpoch:p.sessionEpoch,
    scopeEpoch:p.scopeEpoch,generation:p.generation,from:p.today,to:'2026-12-31'};
}
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
function fixture(){
  let token:string|null='test-bearer',now=1000,online=true,reads=0,discoveries=0;
  let discovery:(g:number)=>Promise<LeaseWorkspaceProof|null>=async g=>proof(g),read:()=>Promise<unknown>=async()=>({ok:true});
  const session=new FleetLeaseWorkspaceSession({actorId,token:()=>token,now:()=>now,available:()=>online,
    discover:async(_t,_a,g)=>{++discoveries;return discovery(g);},read:async()=>{++reads;return read();}});
  return {session,setToken:(v:string|null)=>{token=v;},time:(v:number)=>{now=v;},offline:()=>{online=false;},
    setDiscover:(f:typeof discovery)=>{discovery=f;},setRead:(f:typeof read)=>{read=f;},reads:()=>reads,discoveries:()=>discoveries};
}
test('no local actor/token proof and no auto read until explicit server confirmation',async()=>{
  const f=fixture();assert.equal(f.session.identity(),null);assert.equal(f.discoveries(),0);
  await assert.rejects(f.session.read(context(proof(1))));assert.equal(f.reads(),0);
  const p=(await f.session.confirm())!;assert.equal(f.session.identity()?.actorId,actorId);
  assert.deepEqual(await f.session.read(context(p)),{ok:true});
  assert.deepEqual(leaseWorkspaceDefaultRange(p.today),{from:'2026-12-01',to:'2026-12-31'});
});
test('same-value ABA invalidation cannot install old discovery and keeps single flight',async()=>{
  const f=fixture(),d=deferred<LeaseWorkspaceProof|null>();f.setDiscover(()=>d.promise);
  const first=f.session.confirm();f.setToken(null);f.session.invalidate();f.setToken('test-bearer');
  assert.equal(await f.session.confirm(),null);d.resolve(proof(1));assert.equal(await first,null);
  assert.equal(f.session.identity(),null);assert.equal(f.discoveries(),1);
  f.setDiscover(async g=>proof(g));assert.ok(await f.session.confirm());
});
test('expiry and offline hide identity immediately and discard in-flight calendar',async()=>{
  const f=fixture(),p=(await f.session.confirm())!,d=deferred<unknown>();f.setRead(()=>d.promise);
  const read=f.session.read(context(p));f.offline();assert.equal(f.session.identity(),null);
  f.session.invalidate();d.resolve({private:'stale'});await assert.rejects(read);
  const g=fixture();await g.session.confirm();g.time(4000);assert.equal(g.session.proof(),null);
  g.session.expire();assert.equal(g.session.snapshot().proof,null);
});
test('different scope, actor, or failed confirmation cannot read',async()=>{
  const f=fixture(),p=(await f.session.confirm())!;
  await assert.rejects(f.session.read({...context(p),scopeEpoch:'c'.repeat(64)}));
  await assert.rejects(f.session.read({...context(p),actorId:'other'}));assert.equal(f.reads(),0);
  f.setDiscover(async()=>null);assert.equal(await f.session.confirm(),null);
  assert.equal(f.session.snapshot().failed,true);assert.equal(f.session.identity(),null);
});
