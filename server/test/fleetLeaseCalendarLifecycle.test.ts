import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeaseCalendarLifecycle} from '../../web/src/screens/fleetLeaseCalendarLifecycle.ts';
import {leaseCalendarView,type LeaseCalendarContext} from '../../web/src/screens/fleetLeaseCalendarView.ts';

const grant:LeaseCalendarContext={capability:'fleet_lease_calendar_owner',
  actorId:'10000000-0000-4000-8000-000000000001',sessionEpoch:'session-a',
  scopeEpoch:'scope-a',generation:1,from:'2026-12-01',to:'2026-12-07'};
const row={id:'a'.repeat(64),vehicle_id:'10000000-0000-4000-8000-000000000002',
  kind:'leasing',day:'2026-12-02',status:'upcoming',source:'confirmed_contract'};
const payload={status:'complete',items:[row],unknown:0,truncated:false};
function fixture(){
  let now=1000;
  const c=new FleetLeaseCalendarLifecycle(()=>now);
  c.setGrant(grant);
  return {c,advance:(n:number)=>{now+=n;},view:()=>{
    const s=c.getSnapshot();return leaseCalendarView(s.current,s.envelope,now,true);
  }};
}
function deferred(){
  let resolve!:(value:unknown)=>void;
  const promise=new Promise<unknown>(r=>{resolve=r;});
  return {resolve,promise};
}
test('refresh clears previous private data before loading and normalizes result',async()=>{
  const {c,view}=fixture();
  await c.refresh(async()=>payload);
  assert.equal(view().status,'complete');
  const pending=deferred(),task=c.refresh(()=>pending.promise);
  assert.equal(c.getSnapshot().loading,true);
  assert.equal(c.getSnapshot().envelope,null);
  pending.resolve(payload);await task;
  assert.equal(view().items.length,1);
});
test('late response after a newer request cannot overwrite it',async()=>{
  const {c,view}=fixture(),old=deferred();
  const task=c.refresh(()=>old.promise);
  await c.refresh(async()=>({...payload,items:[],unknown:1}));
  old.resolve(payload);await task;
  assert.equal(view().items.length,0);
  assert.equal(view().unknown,1);
});
test('range and epoch change discard in-flight or displayed data',async()=>{
  const {c,view}=fixture(),old=deferred();
  const task=c.refresh(()=>old.promise);
  c.setGrant({...grant,from:'2026-12-03'});
  old.resolve(payload);await task;
  assert.equal(c.getSnapshot().envelope,null);
  await c.refresh(async()=>({...payload,items:[]}));
  assert.equal(view().status,'complete');
  c.setGrant({...grant,scopeEpoch:'scope-b'});
  assert.equal(c.getSnapshot().envelope,null);
});
test('revocation blocks same grant even after date change; fresh generation can reauthorize',async()=>{
  const {c,view}=fixture(),old=deferred();
  const task=c.refresh(()=>old.promise);
  c.invalidate();
  c.setGrant({...grant,from:'2026-12-02'});
  assert.equal(c.getSnapshot().requiresGrant,true);
  old.resolve(payload);await task;
  assert.equal(view().status,'hidden');
  c.setGrant({...grant,generation:2});
  await c.refresh(async()=>payload);
  assert.equal(view().status,'complete');
  c.setGrant(grant);
  assert.equal(c.getSnapshot().grant?.generation,2);
});
test('display TTL and pending request deadline clear private state',async()=>{
  const {c,advance,view}=fixture();
  await c.refresh(async()=>payload);
  advance(30000);c.expire();
  assert.equal(view().status,'unavailable');
  assert.equal(c.getSnapshot().envelope,null);
  const old=deferred(),task=c.refresh(()=>old.promise);
  advance(12000);c.expire();
  assert.equal(c.getSnapshot().loading,false);
  old.resolve(payload);await task;
  assert.equal(c.getSnapshot().envelope,null);
});
test('invalid DTO and failed read never retain previous private rows',async()=>{
  const {c,view}=fixture();
  await c.refresh(async()=>payload);
  await c.refresh(async()=>({...payload,items:[{...row,contractId:'private'}]}));
  assert.equal(view().status,'unavailable');
  assert.equal(c.getSnapshot().envelope,null);
  await c.refresh(async()=>{throw Error('offline');});
  assert.equal(view().status,'unavailable');
  assert.equal(c.getSnapshot().loading,false);
});
test('cleanup discards in-flight read without unblocking a revoked grant',async()=>{
  const {c}=fixture(),old=deferred();
  const task=c.refresh(()=>old.promise);
  c.suspend();old.resolve(payload);await task;
  assert.equal(c.getSnapshot().envelope,null);
  assert.equal(c.getSnapshot().requiresGrant,false);
  c.invalidate();c.suspend();c.setGrant(grant);
  assert.equal(c.getSnapshot().requiresGrant,true);
  assert.equal(c.getSnapshot().grant,null);
});
