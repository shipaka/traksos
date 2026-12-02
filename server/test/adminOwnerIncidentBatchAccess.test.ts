import test from 'node:test';
import assert from 'node:assert/strict';
import {IncidentBatchAccess,type BatchAccessScope} from '../../web/src/screens/adminOwnerIncidentBatchAccess.ts';
import type {BatchDependencies,BatchInput} from '../../web/src/screens/adminOwnerIncidentBatchView.ts';
import type {IncidentBatchCapability} from '../../web/src/screens/adminOwnerIncidentBatchCapability.ts';
const actorId='11111111-1111-1111-1111-111111111111',id='22222222-2222-2222-2222-222222222222';
const scope={actorId,sessionGeneration:'s1'},runBinding='a'.repeat(64),receiptBinding='b'.repeat(64);
const cap={status:'available',actorId,runBinding,receiptBinding};
const input={requestId:id,limit:5,cursor:null};
const page={status:'complete_page',observed:0,counts:{notified:0,alreadyNotified:0,notDue:0,stale:0,unavailable:0,uncertain:0},next:null,scanExhausted:true};
function fixture(read:()=>Promise<unknown>=async()=>cap){
  let active:BatchAccessScope|null=scope,seq=0,pending:BatchInput|null=null,reads=0,sends=0,receipts=0,reserves=0;
  const caps:IncidentBatchCapability[]=[];
  const access=new IncidentBatchAccess({isCurrent:s=>!!active&&s.actorId===active.actorId&&s.sessionGeneration===active.sessionGeneration,
    read:async()=>{reads++;return read();},newGeneration:()=>String(++seq),create:(_g,current,c):BatchDependencies=>{
      caps.push(c);
      return {isCurrent:current,newRequestId:()=>id,canRun:()=>!!c.runBinding,canReceipt:()=>!!c.receiptBinding,
        pending:async()=>pending,reserve:async(_g,i)=>{reserves++;pending=i;return true;},clear:async()=>{pending=null;return true;},
        send:async()=>{sends++;return page;},receipt:async()=>{receipts++;return {status:'confirmed',requestId:id,page};}};
    }});
  return {access,caps,counts:()=>({reads,sends,receipts,reserves}),setPending:(i:BatchInput)=>{pending=i;},scope:(s:BatchAccessScope|null)=>{active=s;}};
}
test('explicit capability discovery does not create coordinator or issue commands',async()=>{
  const f=fixture();assert.equal(f.access.snapshot(scope),null);
  assert.equal(await f.access.discover(scope),true);
  const g=f.access.snapshot(scope)!;assert.notEqual(g.generation,runBinding);assert.notEqual(g.generation,receiptBinding);
  assert.equal(f.access.root.snapshot(),null);
  assert.deepEqual(f.counts(),{reads:1,sends:0,receipts:0,reserves:0});
  assert.equal(await f.access.root.open(g,actorId),true);assert.deepEqual(f.caps,[{actorId,runBinding,receiptBinding}]);
});
test('receipt-only permission cannot reserve or dispatch even via coordinator',async()=>{
  const f=fixture(async()=>({...cap,runBinding:null}));f.setPending(input);
  await f.access.discover(scope);await f.access.root.open(f.access.snapshot(scope)!,actorId);
  const c=f.access.root.snapshot()!.coordinator;assert.equal(c.canRun(),false);assert.equal(c.canReceipt(),true);
  await c.dispatch(true,5);assert.equal(f.counts().reserves,0);assert.equal(f.counts().sends,0);
  assert.equal((await c.recover()).status,'done');assert.equal(f.counts().receipts,1);
});
test('run-only grant cannot read receipt',async()=>{
  const f=fixture(async()=>({...cap,receiptBinding:null}));f.setPending(input);
  await f.access.discover(scope);await f.access.root.open(f.access.snapshot(scope)!,actorId);
  const c=f.access.root.snapshot()!.coordinator;
  assert.equal(c.canReceipt(),false);await c.recover();assert.equal(f.counts().receipts,0);
});
test('malformed or foreign capability never grants access',async()=>{
  for(const raw of [{...cap,actorId:id},{...cap,runBinding:null,receiptBinding:null},{...cap,extra:true}]){
    const f=fixture(async()=>raw);assert.equal(await f.access.discover(scope),false);assert.equal(f.access.snapshot(scope),null);
  }
});
test('late discovery after invalidation cannot install capability or overlap',async()=>{
  let release!:(v:unknown)=>void;
  const f=fixture(()=>new Promise(resolve=>{release=resolve;}));
  const pending=f.access.discover(scope);assert.equal(await f.access.discover(scope),false);
  f.access.invalidate();release(cap);assert.equal(await pending,false);assert.equal(f.access.snapshot(scope),null);
});
test('fresh local generation required after explicit refresh; old coordinator retired',async()=>{
  const f=fixture();await f.access.discover(scope);const first=f.access.snapshot(scope)!;
  await f.access.root.open(first,actorId);const old=f.access.root.snapshot()!.coordinator;
  await f.access.discover(scope);const second=f.access.snapshot(scope)!;
  assert.notEqual(first.generation,second.generation);assert.equal(await f.access.root.open(first,actorId),false);
  await old.dispatch(true,5);assert.equal(f.counts().sends,0);
  assert.equal(await f.access.root.open(second,actorId),true);
});
test('parent scope loss hides grant and blocks actions; new scope requires discovery',async()=>{
  const f=fixture();await f.access.discover(scope);await f.access.root.open(f.access.snapshot(scope)!,actorId);
  const old=f.access.root.snapshot()!.coordinator,next={...scope,sessionGeneration:'s2'};
  f.scope(next);f.access.retain(next);
  assert.equal(f.access.snapshot(next),null);assert.equal(old.canRun(),false);
  assert.equal(await f.access.discover(scope),false);assert.equal(await f.access.discover(next),true);
});

test('parent scope transition while discovery is pending retires the captured request',async()=>{
  let release!:(v:unknown)=>void;
  const f=fixture(()=>new Promise(resolve=>{release=resolve;}));
  const pending=f.access.discover(scope),next={...scope,sessionGeneration:'s2'};
  f.scope(next);f.access.retain(next);release(cap);
  assert.equal(await pending,false);assert.equal(f.access.snapshot(next),null);
});
