import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {NextWorkSnapshot} from '../src/domain/nextWorkAdvisory.ts';
import {NextWorkNotificationService,type NextWorkNotificationAuthority,type AdvisoryReservation} from '../src/services/nextWorkNotification.ts';

const trigger={performerId:'master-1',completedOrderId:'old-1'};
function harness(){
  const state={inTx:false,committed:false,reads:0,attempts:0,failInsert:false,failDelivery:false,
    allowed:true,claimed:false,rows:[] as unknown[][],reservation:null as AdvisoryReservation|null};
  const snapshot:NextWorkSnapshot={
    observedAtMs:9900,
    completion:{orderId:'old-1',performerId:'master-1',status:'completed',completedAtMs:9500},
    performer:{id:'master-1',active:true,optedIn:true,lineStatus:'online',paused:false,busy:false,hasConflictingReservation:false},
    offers:[{orderId:'new-1',offerId:'offer-1',performerId:'master-1',orderStatus:'searching',
      offerStatus:'available',eligible:true,validUntilMs:11000,alreadyNotified:false}],
  };
  const q:Queryable={
    async query<T>(_sql:string,params?:unknown[]):Promise<T[]>{
      assert.equal(state.inTx,true);
      if(state.failInsert) throw new Error('inbox unavailable');
      state.rows.push(params??[]);
      return [];
    },
    async one<T>():Promise<T|null>{return null;},
  };
  const db:Db={...q,driver:'pg',async exec(){},async close(){},
    async tx<T>(fn:(q:Queryable)=>Promise<T>):Promise<T>{
      const before=state.claimed,rows=state.rows.length;
      state.inTx=true;state.committed=false;
      try{const result=await fn(q);state.committed=true;return result;}
      catch(e){state.claimed=before;state.rows.length=rows;throw e;}
      finally{state.inTx=false;}
    }};
  const authority:NextWorkNotificationAuthority={
    async readLocked(){assert.equal(state.inTx,true);state.reads++;return snapshot;},
    async reserveLocked(_q,reservation){
      assert.equal(state.inTx,true);state.reservation=reservation;
      if(state.claimed)return false;
      state.claimed=true;return true;
    },
    async mayDeliver(){assert.equal(state.inTx,false);assert.equal(state.committed,true);return state.allowed;},
  };
  const notifier={async deliverStored(ids:unknown,event:unknown,msg:unknown){
    assert.equal(state.inTx,false);assert.equal(state.committed,true);
    assert.deepEqual(ids,['master-1']);assert.deepEqual(event,{type:'next_work_advisory'});
    assert.equal(JSON.stringify(msg).includes('new-1'),false);
    state.attempts++;
    if(state.failDelivery)throw new Error('transport unavailable');
  }};
  const make=(enabled=true)=>new NextWorkNotificationService(db,authority,notifier,
    {enabled,maxSnapshotAgeMs:1000,completionWindowMs:3000},()=>10000);
  return {state,snapshot,make,db};
}
test('disabled and unsupported storage never read evidence',async()=>{
  const h=harness();
  assert.deepEqual(await h.make(false).afterCompletion(trigger),{kind:'skipped',reason:'disabled'});
  h.db.driver='mini';
  assert.deepEqual(await h.make().afterCompletion(trigger),{kind:'skipped',reason:'unsupported_storage'});
  assert.equal(h.state.reads,0);
});
test('exact completion binding rejects foreign or unrelated source',async()=>{
  const h=harness();h.snapshot.completion.orderId='other';
  assert.deepEqual(await h.make().afterCompletion(trigger),{kind:'skipped',reason:'unverified_trigger'});
  assert.equal(h.state.rows.length,0);
});
test('one committed generic inbox notification and both stable reservation keys',async()=>{
  const h=harness();
  assert.deepEqual(await h.make().afterCompletion(trigger),{kind:'stored',delivery:'attempted'});
  assert.equal(h.state.rows.length,1);assert.equal(h.state.attempts,1);
  assert.equal(h.state.rows[0]![0],'master-1');
  assert.deepEqual(JSON.parse(String(h.state.rows[0]![4])),{type:'next_work_advisory'});
  assert.equal(h.state.reservation?.offerKey,'next-work:v1:master-1:offer-1');
  assert.equal(h.state.reservation?.completionKey,'next-work-completion:v1:master-1:old-1');
  assert.deepEqual(await h.make().afterCompletion(trigger),{kind:'skipped',reason:'already_claimed_or_ineligible'});
  assert.equal(h.state.rows.length,1);assert.equal(h.state.attempts,1);
});
test('failed inbox write rolls back reservation and never sends',async()=>{
  const h=harness();h.state.failInsert=true;
  await assert.rejects(h.make().afterCompletion(trigger),/inbox unavailable/);
  assert.equal(h.state.claimed,false);assert.equal(h.state.attempts,0);
  h.state.failInsert=false;
  assert.deepEqual(await h.make().afterCompletion(trigger),{kind:'stored',delivery:'attempted'});
});
test('revoked eligibility after commit suppresses push, preserves generic inbox',async()=>{
  const h=harness();h.state.allowed=false;
  assert.deepEqual(await h.make().afterCompletion(trigger),{kind:'stored',delivery:'suppressed'});
  assert.equal(h.state.rows.length,1);assert.equal(h.state.attempts,0);
});
test('post-commit transport failure does not retry or remove stored notification',async()=>{
  const h=harness();h.state.failDelivery=true;
  assert.deepEqual(await h.make().afterCompletion(trigger),{kind:'stored',delivery:'failed'});
  assert.deepEqual(await h.make().afterCompletion(trigger),{kind:'skipped',reason:'already_claimed_or_ineligible'});
  assert.equal(h.state.rows.length,1);assert.equal(h.state.attempts,1);
});
