import test from 'node:test';
import assert from 'node:assert/strict';
import {IncidentBatchRoot} from '../../web/src/screens/adminOwnerIncidentBatchRoot.ts';
import type {BatchDependencies,BatchInput} from '../../web/src/screens/adminOwnerIncidentBatchView.ts';
const actorId='11111111-1111-1111-1111-111111111111',id='22222222-2222-2222-2222-222222222222';
const grant={actorId,generation:'g1'},next={...grant,generation:'g2'};
const page={status:'complete_page',observed:0,counts:{notified:0,alreadyNotified:0,notDue:0,stale:0,unavailable:0,uncertain:0},next:null,scanExhausted:true};
function fixture(overrides:Partial<BatchDependencies>={}){
  let pending:BatchInput|null=null,allowed=true,creates=0,sends=0,receipts=0;
  const root=new IncidentBatchRoot({isCurrent:()=>allowed,create:(_g,current)=>{
    creates++;
    return {isCurrent:current,newRequestId:()=>id,reserve:async(_g,i)=>{pending=i;return true;},
      pending:async()=>pending,clear:async()=>{pending=null;return true;},
      send:async()=>{sends++;return page;},receipt:async()=>{receipts++;return {status:'confirmed',requestId:id,page};},...overrides};
  }});
  return {root,counts:()=>({creates,sends,receipts}),deny:()=>{allowed=false;},allow:()=>{allowed=true;},pending:(i:BatchInput)=>{pending=i;}};
}
test('explicit grant required; opening only inspects local pending',async()=>{
  const f=fixture();assert.equal(await f.root.open({...grant,token:'secret'},actorId),false);
  assert.equal(await f.root.open(grant,id),false);
  assert.equal(await f.root.open(grant,actorId),true);
  assert.equal(f.root.snapshot()?.coordinator.snapshot().status,'ready');
  assert.deepEqual(f.counts(),{creates:1,sends:0,receipts:0});
  assert.equal(await f.root.open(grant,actorId),true);assert.equal(f.counts().creates,1);
});
test('existing pending blocks dispatch until manually recovered',async()=>{
  const f=fixture();f.pending({requestId:id,limit:5,cursor:null});
  await f.root.open(grant,actorId);const c=f.root.snapshot()!.coordinator;
  assert.equal(c.snapshot().status,'blocked');await c.dispatch(true,5);assert.equal(f.counts().sends,0);
  assert.equal((await c.recover()).status,'done');assert.equal(f.counts().receipts,1);
});
test('retired grant cannot be reopened; fresh generation can',async()=>{
  const f=fixture();await f.root.open(grant,actorId);const old=f.root.snapshot()!.coordinator;
  f.root.invalidate();assert.equal(f.root.snapshot(),null);
  assert.equal(await f.root.open(grant,actorId),false);
  assert.equal(await f.root.open(next,actorId),true);
  assert.equal((await old.dispatch(true,5)).status,'blocked');assert.equal(f.counts().sends,0);
});
test('invalidated flight drains before a fresh generation can open',async()=>{
  let release!:(v:unknown)=>void;
  const f=fixture({send:()=>new Promise(resolve=>{release=resolve;})});
  await f.root.open(grant,actorId);const c=f.root.snapshot()!.coordinator;
  const flight=c.dispatch(true,5);await Promise.resolve();
  f.root.invalidate();assert.equal(await f.root.open(next,actorId),false);
  release(page);await flight;
  assert.equal(await f.root.open(next,actorId),true);
  assert.equal(f.root.snapshot()?.coordinator.snapshot().status,'blocked');
});
test('late local inspection cannot restore invalidated root',async()=>{
  let release!:(v:null)=>void;
  const f=fixture({pending:()=>new Promise(resolve=>{release=resolve;})});
  const opening=f.root.open(grant,actorId);f.root.invalidate();release(null);
  assert.equal(await opening,false);assert.equal(f.root.snapshot(),null);
});
test('parent denial hides active snapshot and cannot send',async()=>{
  const f=fixture();await f.root.open(grant,actorId);const c=f.root.snapshot()!.coordinator;
  f.deny();assert.equal(f.root.snapshot(),null);assert.equal((await c.dispatch(true,5)).status,'blocked');
  f.root.invalidate();f.allow();assert.equal(await f.root.open(grant,actorId),false);
});
