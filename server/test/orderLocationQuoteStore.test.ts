import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {OrderLocationQuoteStore,type LockedLocationCalculation} from '../src/services/orderLocationQuoteStore.ts';
import type {LocationOrderSnapshot,LocationTariffEvidence} from '../src/domain/orderLocationConsent.ts';
const orderId='00000000-0000-4000-8000-000000000001',ownerId='00000000-0000-4000-8000-000000000002',
  performerId='00000000-0000-4000-8000-000000000003',proposalId='00000000-0000-4000-8000-000000000004',
  quoteId='00000000-0000-4000-8000-000000000005';
const o:LocationOrderSnapshot={orderId,ownerId,performerId,revision:'r:21',status:'en_route',service:'electric',
  location:{lat:59.9,lng:30.3,regionId:'spb',zoneId:'spb'},agreedCallOut:100000,standaloneRoadCall:true,reconsentEligible:true};
const l={lat:59.95,lng:30.4,regionId:'spb',zoneId:'spb'},requestId='request-01';
const p:LocationTariffEvidence={orderId,orderRevision:o.revision,quoteId,tariffRevision:'tariff-1',
  location:l,callOut:120000,currency:'RUB',issuedAtMs:100,expiresAtMs:900,verified:true};
const ref={kind:'issue',requestId} as const;
function fixture(opts:{missing?:boolean;corrupt?:boolean;owner?:string;price?:number;revision?:string;clock?:string[];
  disabled?:boolean;mini?:boolean;unverified?:boolean}={}){
  const calls:string[]=[];let i=0;
  const digest=createHash('sha256').update(JSON.stringify(['location-quote-v1',ownerId,requestId,p.orderId,p.orderRevision,
    p.quoteId,p.tariffRevision,l.lat,l.lng,l.regionId,l.zoneId,p.callOut,p.currency,p.issuedAtMs,p.expiresAtMs,p.verified])).digest('hex');
  const q={async one(sql:string,args:unknown[]=[]){
    if(sql.includes('clock_timestamp()')){calls.push('clock');return {ms:opts.clock?.[i++]??'400'};}
    if(sql.includes('order_location_quotes')){
      calls.push('quote');
      if(sql.includes('join order_location_proposals')){assert.deepEqual(args,[orderId,ownerId,quoteId,proposalId]);assert.match(sql,/p.issue_request_id=c.request_id/);}
      else assert.deepEqual(args,[orderId,ownerId,requestId]);
      return opts.missing?null:{order_id:orderId,owner_id:opts.owner??ownerId,request_id:requestId,quote_id:quoteId,
        quote:structuredClone(p),digest:opts.corrupt?'f'.repeat(64):digest};
    }
    throw new Error('unexpected query '+sql);
  }} as unknown as Queryable;
  const db={driver:opts.mini?'mini':'pg'} as Db;
  const calc:LockedLocationCalculation=async(t,order,location)=>{
    assert.equal(t,q);assert.equal(order.orderId,orderId);assert.deepEqual(location,l);calls.push('calculate');
    return {tariffRevision:opts.revision??p.tariffRevision,callOut:opts.price??p.callOut,verified:!opts.unverified};
  };
  return {q,calls,store:new OrderLocationQuoteStore(db,calc,!opts.disabled)};
}
test('exact issue lookup revalidates original quote, does not mint or renew',async()=>{
  const f=fixture(),v=await f.store.read(f.q,o,l,ref);assert.deepEqual(v,p);
  assert.deepEqual(f.calls,['quote','clock','calculate','clock']);assert.notEqual(v,p);
});
test('decision lookup binds proposal, owner, original request and quote',async()=>{
  const f=fixture();assert.deepEqual(await f.store.read(f.q,o,l,{kind:'decision',proposalId,quoteId,tariffRevision:'tariff-1'}),p);
});
test('disabled and mini do not query or prepare',async()=>{
  for(const opts of [{disabled:true},{mini:true}]){
    const f=fixture(opts);assert.equal(await f.store.read(f.q,o,l,ref),null);
    assert.deepEqual(await f.store.prepare({orderId,actorId:ownerId,sessionHash:'a'.repeat(64)},{requestId,location:l}),{kind:'blocked'});
    assert.deepEqual(f.calls,[]);
  }
});
test('missing, corrupt or foreign quote fails without calculation',async()=>{
  for(const opts of [{missing:true},{corrupt:true},{owner:performerId}]){
    const f=fixture(opts);assert.equal(await f.store.read(f.q,o,l,ref),null);assert.deepEqual(f.calls,['quote']);
  }
});
test('request point and order revision cannot change on replay',async()=>{
  const f=fixture();assert.equal(await f.store.read(f.q,o,{...l,lat:59.96},ref),null);
  assert.equal(await f.store.read(f.q,{...o,revision:'r:22'},l,ref),null);
  assert.ok(!f.calls.includes('calculate'));
});
test('new tariff revision, price or unverified calculation invalidates old quote',async()=>{
  for(const opts of [{revision:'tariff-2'},{price:120001},{unverified:true}]){
    const f=fixture(opts);assert.equal(await f.store.read(f.q,o,l,ref),null);
  }
});
test('expired quote and backwards clock cannot be revived by revalidation',async()=>{
  for(const clock of [['900'],['400','900'],['400','399']]){
    const f=fixture({clock});assert.equal(await f.store.read(f.q,o,l,ref),null);
  }
});
