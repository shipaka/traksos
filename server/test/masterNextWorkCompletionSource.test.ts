import test from 'node:test';
import assert from 'node:assert/strict';
import {MasterNextWorkCompletionSource} from '../../web/src/screens/masterNextWorkCompletionSource.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const g={actorId:id(1),sessionMarker:'local',generation:1};
const base=Date.parse('2026-12-02T12:00:00Z');
const detail={id:id(2),you:'performer',status:'completed',performer:{id:id(1)},completedAt:'2026-12-02T11:59:00Z',unilateralClosure:null};
function fixture(read:()=>Promise<unknown>=async()=>detail){
  let w=base,m=10,live=true,reads=0;
  const source=new MasterNextWorkCompletionSource({live:()=>live,readOrder:()=>{reads++;return read();},wall:()=>w,mono:()=>m},1000);
  return {source,reads:()=>reads,time:(a:number,b:number)=>{w+=a;m+=b;},live:(b:boolean)=>{live=b;}};
}
test('exact selected confirmed detail yields bounded minimal observation',async()=>{
  const f=fixture();assert.equal(f.reads(),0);
  const c=await f.source.refresh(g,id(2));assert.ok(c);assert.equal(c.completedOrderId,id(2));
  assert.equal(f.source.isCurrent(c),true);assert.equal(f.reads(),1);
  assert.deepEqual(Object.keys(c).sort(),['completedOrderId','generation','performerId','status']);
  f.time(1000,1000);assert.equal(f.source.isCurrent(c),false);
});
test('foreign candidate, wrong performer, wrong ID, pending and unknown closure are rejected',async()=>{
  for(const raw of [{...detail,you:'candidate'},{...detail,performer:{id:id(3)}},{...detail,id:id(3)},
    {...detail,status:'awaiting_confirmation'},{...detail,unilateralClosure:{status:'disputed'}},
    {...detail,unilateralClosure:{status:'pending_client'}},{...detail,unilateralClosure:undefined},
    {...detail,completedAt:null},{...detail,completedAt:'2027-01-01T00:00:00Z'}]){
    assert.equal(await fixture(async()=>raw).source.refresh(g,id(2)),null);
  }
});
test('confirmed unilateral acceptance is recognized',async()=>{
  const f=fixture(async()=>({...detail,unilateralClosure:{status:'accepted'}}));
  assert.ok(await f.source.refresh(g,id(2)));
});
test('does not issue a request without valid current selection',async()=>{
  const f=fixture();assert.equal(await f.source.refresh(g,'archive'),null);
  f.live(false);assert.equal(await f.source.refresh(g,id(2)),null);assert.equal(f.reads(),0);
});
test('invalidate during read rejects obsolete reply even after same scope returns',async()=>{
  let resolve!:(x:unknown)=>void;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const pending=f.source.refresh(g,id(2));f.source.invalidate();resolve(detail);
  assert.equal(await pending,null);
});
test('a late first request cannot erase the newer observation',async()=>{
  let resolve!:(x:unknown)=>void,calls=0;
  const f=fixture(()=>++calls===1?new Promise(r=>{resolve=r;}):Promise.resolve(detail));
  const first=f.source.refresh(g,id(2)),second=await f.source.refresh(g,id(2));
  assert.ok(second);resolve(detail);assert.equal(await first,null);assert.equal(f.source.isCurrent(second),true);
});
test('scope loss and monotonic clock rollback hide observation',async()=>{
  const f=fixture();const c=await f.source.refresh(g,id(2));assert.ok(c);
  f.live(false);assert.equal(f.source.isCurrent(c),false);f.live(true);
  assert.equal(f.source.isCurrent(c),false);const next=await f.source.refresh(g,id(2));assert.ok(next);
  f.time(1,-1);assert.equal(f.source.isCurrent(next),false);
});
test('transport failure or expired request does not yield completion',async()=>{
  assert.equal(await fixture(async()=>{throw Error('network');}).source.refresh(g,id(2)),null);
  let resolve!:(x:unknown)=>void;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const pending=f.source.refresh(g,id(2));f.time(1000,1000);resolve(detail);assert.equal(await pending,null);
});
