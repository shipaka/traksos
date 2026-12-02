import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AdvisoryReservation} from '../src/services/nextWorkNotification.ts';
import {NextWorkReservationStore,canConsiderUnsentOffer} from '../src/services/nextWorkReservationStore.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const r:AdvisoryReservation={performerId:id(1),completedOrderId:id(2),offerId:id(3),suggestedOrderId:id(4),
  offerKey:'next-work:v1:'+id(1)+':'+id(3),completionKey:'next-work-completion:v1:'+id(1)+':'+id(2)};
function harness(){
  const s={proof:true,eligible:true,insert:true,calls:[] as {sql:string,params?:unknown[]}[],checks:0};
  const q:Queryable={
    async query<T>():Promise<T[]>{throw new Error('unexpected query');},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      s.calls.push({sql,params});
      const ok=sql.includes('insert into')?s.insert:s.proof;
      return ok?({ok:true} as T):null;
    }
  };
  const store=new NextWorkReservationStore(async(tx,row)=>{
    assert.equal(tx,q);assert.deepEqual(row,r);s.checks++;return s.eligible;
  });
  return {s,q,store};
}
test('ordinary dispatch attempt is not evidence of delivery or permission to resend',()=>{
  const base={status:'bidding',sentAt:null,ringUntil:new Date(2000)};
  assert.equal(canConsiderUnsentOffer(base,1000),true);
  assert.equal(canConsiderUnsentOffer({...base,sentAt:new Date(900)},1000),false);
  assert.equal(canConsiderUnsentOffer({...base,status:'queued'},1000),false);
  assert.equal(canConsiderUnsentOffer({...base,status:'lost'},1000),false);
  assert.equal(canConsiderUnsentOffer({...base,ringUntil:new Date(1000)},1000),false);
  assert.equal(canConsiderUnsentOffer({...base,ringUntil:null},1000),false);
});
test('reject invalid or cross-bound key before any SQL',async()=>{
  const {s,q,store}=harness();
  for(const x of [{...r,offerKey:'other'},{...r,completionKey:'other'},{...r,offerId:'bad'},{...r,suggestedOrderId:r.completedOrderId}]){
    assert.equal(await store.reserveLocked(q,x),false);
  }
  assert.equal(s.calls.length,0);
});
test('missing current locked proof never reaches authority or insert',async()=>{
  const {s,q,store}=harness();s.proof=false;
  assert.equal(await store.reserveLocked(q,r),false);
  assert.equal(s.checks,0);assert.equal(s.calls.length,1);
});
test('canonical denial leaves no reservation',async()=>{
  const {s,q,store}=harness();s.eligible=false;
  assert.equal(await store.reserveLocked(q,r),false);
  assert.equal(s.checks,1);assert.equal(s.calls.length,1);
});
test('exact SQL tuple, row locks and single conflict-safe insertion',async()=>{
  const {s,q,store}=harness();
  assert.equal(await store.reserveLocked(q,r),true);
  assert.equal(s.calls.length,2);
  for(const c of s.calls)assert.deepEqual(c.params,[r.performerId,r.completedOrderId,r.offerId,r.suggestedOrderId]);
  assert.match(s.calls[0]!.sql,/for update of d,o,c/);
  assert.match(s.calls[1]!.sql,/on conflict do nothing/);
  assert.match(s.calls[1]!.sql,/d\.sent_at is null and d\.ring_until>clock_timestamp\(\)/);
});
test('conflict or changed offer yields no new notification reservation',async()=>{
  const {s,q,store}=harness();s.insert=false;
  assert.equal(await store.reserveLocked(q,r),false);
  assert.equal(s.calls.length,2);
});
