import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {proposeLocationChange,type LocationOrderSnapshot,type LocationTariffEvidence} from '../src/domain/orderLocationConsent.ts';
import {OrderLocationReadStore} from '../src/services/orderLocationReadStore.ts';
import type {LocationDecisionPolicy} from '../src/services/orderLocationDecisionStore.ts';
import {createOrderLocationWorkflow} from '../src/services/orderLocationWorkflow.ts';

const id='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',
  performer='00000000-0000-4000-8000-000000000003',proposalId='00000000-0000-4000-8000-000000000004';
const sessionHash='a'.repeat(64),scope={orderId:id,actorId:owner,sessionHash};
const old={lat:59.91,lng:30.3,regionId:'spb',zoneId:'spb'};
const next={lat:59.95,lng:30.35,regionId:'spb',zoneId:'spb'};
const order:LocationOrderSnapshot={orderId:id,ownerId:owner,performerId:performer,revision:'r:1',status:'en_route',
  service:'electric',location:old,agreedCallOut:100000,standaloneRoadCall:true,reconsentEligible:true};
const quote:LocationTariffEvidence={orderId:id,orderRevision:'r:1',quoteId:'q1',tariffRevision:'t:1',
  location:next,callOut:100000,currency:'RUB',issuedAtMs:100,expiresAtMs:1000,verified:true};
const p=proposeLocationChange(order,quote,proposalId,200)!;
function event(sequence:number,role:'owner'|'performer',action:'approve'|'reject'|'cancel'='approve'){
  return {sequence,request_id:'request-'+sequence,actor_id:role==='owner'?owner:performer,role,action,
    proposal_digest:p.digest,at_ms:String(200+sequence)};
}
function fixture(opts:{events?:ReturnType<typeof event>[];count?:number;foreign?:boolean;deny?:boolean;epoch?:string;
  now?:string;sessionExpiry?:number;retired?:string;applied?:string;driver?:'pg'|'mini';enabled?:boolean}={}){
  const events=opts.events??[],calls:string[]=[];
  const q={
    async one(sql:string){
      if(sql.includes('from orders ')){calls.push('order');return opts.foreign?null:{id,client_id:owner,performer_id:performer};}
      if(sql.includes('from order_location_proposals')){calls.push('proposal');return {order_id:id,proposal_id:proposalId,
        proposal_digest:p.digest,order_revision:p.orderRevision,authority_epoch:'epoch-1',proposal:structuredClone(p),
        event_count:opts.count??events.length,retired_ms:opts.retired??null,applied_ms:opts.applied??null,expires_ms:'1000'};}
      if(sql.includes('clock_timestamp')){calls.push('clock');return {ms:opts.now??'400'};}
      throw new Error('unexpected query '+sql);
    },
    async query(sql:string){assert.match(sql,/order by sequence limit 4/);calls.push('events');return structuredClone(events);}
  } as unknown as Queryable;
  const db={driver:opts.driver??'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{calls.push('tx');return fn(q);}} as Db;
  const policy:LocationDecisionPolicy=async(_,s)=>{
    calls.push('policy');assert.equal(s.proposalId,proposalId);
    if(opts.deny)return null;
    return {epoch:opts.epoch??'epoch-1',sessionExpiresAtMs:opts.sessionExpiry??900,order,quote,
      authority:{verified:true,actorId:s.actorId,role:s.actorId===owner?'owner':'performer',
        orderId:id,orderRevision:order.revision,proposalDigest:p.digest}};
  };
  return {store:new OrderLocationReadStore(db,policy,opts.enabled??true),calls,db};
}
test('default workflow is disabled and exposes no apply operation',async()=>{
  const f=fixture(),w=createOrderLocationWorkflow(f.db);
  const c={requestId:'request-01',location:next};
  assert.deepEqual(await w.prepare(scope,c),{kind:'blocked'});
  assert.deepEqual(await w.issue(scope,c),{kind:'blocked'});
  assert.deepEqual(await w.record({...scope,proposalId},{requestId:'request-02',proposalDigest:p.digest,action:'approve'}),{kind:'blocked'});
  assert.deepEqual(await w.read(scope),{kind:'unavailable'});
  assert.equal(w.applyAvailable,false);assert.equal('apply' in w,false);assert.deepEqual(f.calls,[]);
});
test('current proposal is read only after locks and live policy',async()=>{
  const f=fixture(),v=await f.store.read(scope);assert.equal(v.kind,'current');
  if(v.kind!=='current')throw new Error('expected current');
  assert.equal(v.state,'pending');assert.equal(v.canApproveOrReject,true);assert.equal(v.canCancel,true);assert.equal(v.canApply,false);
  assert.deepEqual(v.previousLocation,old);assert.deepEqual(v.nextLocation,next);
  assert.deepEqual(f.calls,['tx','order','proposal','policy','events','clock']);
  assert.ok(!JSON.stringify(v).includes(sessionHash));assert.ok(!JSON.stringify(v).includes(performer));
});
test('same persisted approval yields participant-specific controls',async()=>{
  const f=fixture({events:[event(1,'owner')]});
  const a=await f.store.read(scope),b=await f.store.read({...scope,actorId:performer});
  assert.equal(a.kind,'current');assert.equal(b.kind,'current');
  if(a.kind!=='current'||b.kind!=='current')throw new Error('expected current');
  assert.equal(a.ownerApproved,true);assert.equal(a.performerApproved,false);
  assert.equal(a.canApproveOrReject,false);assert.equal(b.canApproveOrReject,true);
});
test('two approvals are advisory only, cancellation remains available',async()=>{
  const f=fixture({events:[event(1,'owner'),event(2,'performer')]}),v=await f.store.read(scope);
  assert.equal(v.kind,'current');if(v.kind!=='current')throw new Error('expected current');
  assert.equal(v.state,'ready_for_transaction_review');assert.equal(v.canApply,false);
  assert.equal(v.canApproveOrReject,false);assert.equal(v.canCancel,true);
});
test('rejection and cancellation are terminal',async()=>{
  for(const events of [[event(1,'performer','reject')],[event(1,'owner'),event(2,'performer'),event(3,'owner','cancel')]]){
    const v=await fixture({events}).store.read(scope);assert.equal(v.kind,'current');
    if(v.kind!=='current')throw new Error('expected current');
    assert.equal(v.state,events.length===1?'rejected':'cancelled');
    assert.equal(v.canApproveOrReject,false);assert.equal(v.canCancel,false);assert.equal(v.canApply,false);
  }
});
test('foreign, expired, applied, retired and revoked views are indistinguishable',async()=>{
  for(const opts of [{foreign:true},{deny:true},{epoch:'changed'},{now:'1000'},{sessionExpiry:400},{applied:'300'},{retired:'1000'}]){
    assert.deepEqual(await fixture(opts).store.read(scope),{kind:'unavailable'});
  }
});
test('corrupt or incomplete history never returns a positive view',async()=>{
  for(const opts of [{count:1},{events:[event(2,'owner')]},{events:[event(1,'owner'),event(2,'owner')]},
    {events:[event(1,'owner','cancel'),event(2,'performer')]}]){
    assert.deepEqual(await fixture(opts).store.read(scope),{kind:'unavailable'});
  }
});
test('mini or disabled store and malformed session never touch database',async()=>{
  for(const opts of [{driver:'mini' as const},{enabled:false}]){
    const f=fixture(opts);assert.deepEqual(await f.store.read(scope),{kind:'unavailable'});assert.deepEqual(f.calls,[]);
  }
  const f=fixture();assert.deepEqual(await f.store.read({...scope,sessionHash:'bad'}),{kind:'unavailable'});assert.deepEqual(f.calls,[]);
});
