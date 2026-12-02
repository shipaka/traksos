import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {proposeLocationChange} from '../src/domain/orderLocationConsent.ts';
import {createLocationPolicies,type LockedLocationQuoteReader} from '../src/services/orderLocationPolicies.ts';
const orderId='00000000-0000-4000-8000-000000000001',ownerId='00000000-0000-4000-8000-000000000002',
  performerId='00000000-0000-4000-8000-000000000003',proposalId='00000000-0000-4000-8000-000000000004';
const scope={orderId,actorId:ownerId,sessionHash:'a'.repeat(64)};
const location={lat:59.95,lng:30.4,regionId:'spb',zoneId:'spb'};
function fixture(opts:{change?:'revision'|'epoch'|'finance'|'session';badQuote?:'point'|'revision'|'id'|'unverified';
  deny?:boolean;quoteExpired?:boolean}={}){
  let reads=0,quoteCalls=0,lookup:unknown;
  const person=(id:string,roles:string[])=>({id,roles,status:'active',owner_id:null,admin_preview_until:null,
    delete_requested_at:null,deleted_at:null});
  const q={
    async one(sql:string,args:unknown[]=[]){
      if(sql.includes('from orders')&&sql.includes('location_guard_revision')){
        reads++;return {id:orderId,client_id:ownerId,performer_id:performerId,revision:reads>1&&opts.change==='revision'?'22':'21'};
      }
      if(sql.startsWith('select id,client_id')){
        return {id:orderId,client_id:ownerId,created_by:ownerId,performer_id:performerId,service:'electric',
          status:'en_route',location_region:'spb',zone_id:'spb',lat:59.9,lng:30.3,call_out_amount:100000,
          case_root_id:null,continuation_of:null,consult_of:null,parallel_consent:null,estimate:{callOut:100000},
          bill:null,payment_method:'online',client_fee_pct:'5.00',discount_amount:0,work_amount:null};
      }
      if(sql.startsWith('select id from orders'))return null;
      if(sql.includes('from performer_profiles'))return {user_id:performerId,kind:'master',verification:'approved',
        revision:reads>1&&opts.change==='epoch'?'14':'13'};
      if(sql.includes('from sessions'))return opts.deny|| (quoteCalls>0&&opts.change==='session')?null:
        {user_id:args[1],token_hash:scope.sessionHash,expires_ms:'1000'};
      if(sql.includes('clock_timestamp()'))return {ms:'400'};
      throw new Error('unexpected one '+sql);
    },
    async query(sql:string){
      if(sql.includes('from users'))return [{...person(ownerId,['client']),revision:'11'},
        {...person(performerId,['master']),revision:'12'}];
      if(sql.includes('from payments t'))return [{identity:'p1',payload:quoteCalls>0&&opts.change==='finance'?'{"amount":1}':'{"amount":2}',state:'held'}];
      return [];
    }
  } as unknown as Queryable;
  const reader:LockedLocationQuoteReader=async(t,order,l,ref)=>{
    assert.equal(t,q);quoteCalls++;lookup=ref;
    return {orderId,orderRevision:opts.badQuote==='revision'?'r:20':order.revision,
      quoteId:opts.badQuote==='id'?'wrong-quote':'q1',tariffRevision:'t1',location:opts.badQuote==='point'?{...l,lat:l.lat+0.01}:{...l},
      callOut:100000,currency:'RUB',issuedAtMs:100,expiresAtMs:opts.quoteExpired?400:900,verified:opts.badQuote!=='unverified'};
  };
  return {q,policies:createLocationPolicies(reader),calls:()=>quoteCalls,lookup:()=>lookup};
}
test('owner issue derives revision and authority from locked real readers',async()=>{
  const f=fixture(),e=await f.policies.issue(f.q,scope,location,'request-01');
  assert.ok(e);assert.equal(e.order.revision,'r:21');assert.equal(e.ownerAuthorized,true);
  assert.match(e.epoch,/^a:[0-9a-f]{64}$/);assert.equal(e.sessionExpiresAtMs,1000);
  assert.deepEqual(f.lookup(),{kind:'issue',requestId:'request-01'});
  assert.equal(f.calls(),1);
});
test('performer cannot issue and denied session does not reach quote reader',async()=>{
  const a=fixture(),b=fixture({deny:true});
  assert.equal(await a.policies.issue(a.q,{...scope,actorId:performerId},location,'request-01'),null);
  assert.equal(await b.policies.issue(b.q,scope,location,'request-01'),null);
  assert.equal(a.calls()+b.calls(),0);
});
test('changed order, authority, financial rows or revoked session during quote read block evidence',async()=>{
  for(const change of ['revision','epoch','finance','session'] as const){
    const f=fixture({change});assert.equal(await f.policies.issue(f.q,scope,location,'request-01'),null);
  }
});
test('wrong quote point or revision, unverified and expired quote fail closed',async()=>{
  for(const opts of [{badQuote:'point' as const},{badQuote:'revision' as const},{badQuote:'unverified' as const},{quoteExpired:true}]){
    const f=fixture(opts);assert.equal(await f.policies.issue(f.q,scope,location,'request-01'),null);
  }
});
test('invalid request key or cross-region point cannot reach tariff adapter',async()=>{
  const f=fixture();
  assert.equal(await f.policies.issue(f.q,scope,location,'bad'),null);
  assert.equal(await f.policies.issue(f.q,scope,{...location,regionId:'lo',zoneId:'kad30'},'request-01'),null);
  assert.equal(f.calls(),0);
});
test('performer decision reloads original quote and binds exact proposal digest',async()=>{
  const f=fixture(),e=await f.policies.issue(f.q,scope,location,'request-01');assert.ok(e);
  const p=proposeLocationChange(e.order,e.quote,proposalId,400)!;
  const g=fixture(),d=await g.policies.decision(g.q,{...scope,actorId:performerId,proposalId},p);
  assert.ok(d);assert.equal(d.authority.role,'performer');assert.equal(d.authority.proposalDigest,p.digest);
  assert.equal(d.epoch,e.epoch);assert.deepEqual(g.lookup(),{kind:'decision',proposalId,quoteId:'q1',tariffRevision:'t1'});
  const wrong=fixture({badQuote:'id'});
  assert.equal(await wrong.policies.decision(wrong.q,{...scope,proposalId},p),null);
  assert.equal(await g.policies.decision(g.q,{...scope,proposalId}, {...p,digest:'f'.repeat(64)}),null);
});
