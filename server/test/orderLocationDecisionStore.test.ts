import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {proposeLocationChange,type LocationOrderSnapshot,type LocationTariffEvidence} from '../src/domain/orderLocationConsent.ts';
import {OrderLocationDecisionStore,type LocationDecisionPolicy,type LocationDecisionScope} from '../src/services/orderLocationDecisionStore.ts';

const orderId='00000000-0000-4000-8000-000000000001',proposalId='00000000-0000-4000-8000-000000000002';
const ownerId='00000000-0000-4000-8000-000000000003',performerId='00000000-0000-4000-8000-000000000004';
const o:LocationOrderSnapshot={orderId,revision:'r1',ownerId,performerId,status:'en_route',service:'master',
  location:{lat:59.9,lng:30.3,regionId:'spb',zoneId:'z1'},agreedCallOut:100000,
  standaloneRoadCall:true,reconsentEligible:true};
const quote:LocationTariffEvidence={orderId,orderRevision:o.revision,quoteId:'q1',tariffRevision:'t1',
  location:{lat:59.95,lng:30.4,regionId:'spb',zoneId:'z2'},callOut:120000,
  currency:'RUB',issuedAtMs:100,expiresAtMs:1000,verified:true};
const p=proposeLocationChange(o,quote,proposalId,200)!;
const scope:LocationDecisionScope={orderId,proposalId,actorId:ownerId,sessionHash:'a'.repeat(64)};
const cmd={requestId:'request-01',proposalDigest:p.digest,action:'approve'} as const;

function fixture(options:{enabled?:boolean;driver?:'pg'|'mini';foreign?:boolean;epoch?:string;deny?:boolean;
  clock?:string[];count?:number;applied?:string;retired?:string;failCount?:boolean;sessionExpiry?:number}={}){
  const calls:string[]=[];
  let events:Record<string,unknown>[]=[];
  let count=options.count??0;
  let time=0;
  const q={
    async one(sql:string,args:unknown[]=[]){
      if(sql.startsWith('select id,client_id')){calls.push('order_lock');return options.foreign?null:{id:orderId,client_id:ownerId,performer_id:performerId};}
      if(sql.startsWith('select proposal_id')){calls.push('proposal_lock');return {order_id:orderId,proposal_id:proposalId,
        proposal_digest:p.digest,order_revision:o.revision,authority_epoch:'epoch-1',proposal:structuredClone(p),
        event_count:count,retired_ms:options.retired??null,applied_ms:options.applied??null};}
      if(sql.includes('clock_timestamp()')){calls.push('clock');return {ms:options.clock?.[time++]??'400'};}
      if(sql.startsWith('insert into order_location_decisions')){
        calls.push('insert');
        const [, ,sequence,request_id,actor_id,role,action,proposal_digest,at_ms]=args;
        events.push({sequence,request_id,actor_id,role,action,proposal_digest,at_ms:String(at_ms)});
        return {sequence};
      }
      if(sql.startsWith('update order_location_proposals')){
        calls.push('count');
        if(options.failCount)return null;
        return {event_count:++count};
      }
      throw new Error('unexpected one: '+sql);
    },
    async query(sql:string){assert.match(sql,/order by sequence limit 4/);calls.push('history');return structuredClone(events);}
  } as unknown as Queryable;
  const db={driver:options.driver??'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    calls.push('tx');const oldEvents=structuredClone(events),oldCount=count;
    try{return await fn(q);}catch(e){events=oldEvents;count=oldCount;calls.push('rollback');throw e;}
  }} as Db;
  const policy:LocationDecisionPolicy=async(_,s)=>{
    calls.push('policy');if(options.deny)return null;
    return {sessionExpiresAtMs:options.sessionExpiry??999999,epoch:options.epoch??'epoch-1',order:structuredClone(o),quote:structuredClone(quote),
      authority:{verified:true,actorId:s.actorId,role:s.actorId===ownerId?'owner':'performer',
        orderId,orderRevision:o.revision,proposalDigest:p.digest}};
  };
  return {store:new OrderLocationDecisionStore(db,policy,options.enabled??true),calls,events:()=>events,count:()=>count};
}

test('disabled and non-PG stores do not open transactions; invalid scope fails closed',async()=>{
  for(const f of [fixture({enabled:false}),fixture({driver:'mini'})]){
    assert.deepEqual(await f.store.record(scope,cmd),{kind:'blocked'});
    assert.deepEqual(f.calls,[]);
  }
  const f=fixture();assert.equal((await f.store.record({...scope,sessionHash:'bad'},cmd)).kind,'blocked');
  assert.deepEqual(f.calls,[]);
});
test('order and proposal locked before policy, complete history and DB time, then append and count',async()=>{
  const f=fixture();
  assert.deepEqual(await f.store.record(scope,cmd),{kind:'recorded',state:'pending',sequence:1});
  assert.deepEqual(f.calls,['tx','order_lock','proposal_lock','policy','history','clock','insert','count','clock']);
  assert.equal(f.count(),1);
  assert.equal(f.events()[0].at_ms,'400');
});
test('same request is not inserted twice; conflicting request or foreign actor not accepted',async()=>{
  const f=fixture();await f.store.record(scope,cmd);
  assert.deepEqual(await f.store.record(scope,cmd),{kind:'duplicate',state:'pending',sequence:1});
  assert.equal((await f.store.record(scope,{...cmd,action:'reject'})).kind,'blocked');
  assert.equal((await f.store.record({...scope,actorId:performerId},cmd)).kind,'blocked');
  assert.equal(f.events().length,1);
});
test('second party consents and a subsequent cancellation is recorded, never applies order',async()=>{
  const f=fixture();await f.store.record(scope,cmd);
  const r=await f.store.record({...scope,actorId:performerId},{...cmd,requestId:'request-02'});
  assert.deepEqual(r,{kind:'recorded',state:'ready_for_transaction_review',sequence:2});
  const c=await f.store.record(scope,{...cmd,requestId:'request-03',action:'cancel'});
  assert.deepEqual(c,{kind:'recorded',state:'cancelled',sequence:3});
  assert.equal((await f.store.record(scope,{...cmd,requestId:'request-04'})).kind,'blocked');
  assert.equal(f.events().length,3);
});
test('foreign order, revoked policy, changed epoch, applied proposal and missing tail block without append',async()=>{
  for(const opts of [{foreign:true},{deny:true},{epoch:'new-epoch'},{applied:'350'},{retired:'1000'},{count:1}]){
    const f=fixture(opts);assert.equal((await f.store.record(scope,cmd)).kind,'blocked');
    assert.ok(!f.calls.includes('insert'));
  }
});
test('expired or rollback clock after insert rolls back both writes; count conflict also rolls back',async()=>{
  for(const opts of [{clock:['400','1000']},{clock:['400','399']},{failCount:true}]){
    const f=fixture(opts);await assert.rejects(f.store.record(scope,cmd),/location_decision_/);
    assert.equal(f.events().length,0);assert.equal(f.count(),0);assert.ok(f.calls.includes('rollback'));
  }
});
test('bad DB clock and expired proposal never append',async()=>{
  const f=fixture({clock:['bad']});await assert.rejects(f.store.record(scope,cmd),/clock_invalid/);
  const expired=fixture({clock:['1000']});assert.equal((await expired.store.record(scope,cmd)).kind,'blocked');
  assert.ok(!expired.calls.includes('insert'));
});

test('session expiry during decision write rolls back both rows',async()=>{
  const f=fixture({sessionExpiry:500,clock:['400','500']});
  await assert.rejects(f.store.record(scope,cmd),/expired_during_write/);
  assert.equal(f.count(),0);assert.equal(f.events().length,0);
});
