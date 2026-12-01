import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {proposeLocationChange,type LocationOrderSnapshot,type LocationTariffEvidence} from '../src/domain/orderLocationConsent.ts';
import {OrderLocationApplyGate,type LocationApplyAdapters} from '../src/services/orderLocationApplyGate.ts';
import type {LocationDecisionScope} from '../src/services/orderLocationDecisionStore.ts';

const orderId='00000000-0000-4000-8000-000000000001',proposalId='00000000-0000-4000-8000-000000000002',
  ownerId='00000000-0000-4000-8000-000000000003',performerId='00000000-0000-4000-8000-000000000004';
const scope:LocationDecisionScope={orderId,proposalId,actorId:ownerId,sessionHash:'a'.repeat(64)};
const order:LocationOrderSnapshot={orderId,ownerId,performerId,revision:'r1',status:'en_route',service:'electric',
  location:{lat:59.90,lng:30.3,regionId:'spb',zoneId:'spb'},agreedCallOut:100000,
  standaloneRoadCall:true,reconsentEligible:true};
function fixture(opts:{enabled?:boolean;driver?:'pg'|'mini';priceDelta?:boolean;financialDenied?:boolean;
  epoch?:string;count?:number;eventMode?:'missing'|'cancel'|'duplicate'|'wrong_actor'|'reverse_time'|'wrong_digest';
  retired?:boolean;foreign?:boolean;clock?:string[];writeMismatch?:boolean;postMismatch?:boolean;
  staleRevision?:boolean;markerConflict?:boolean}={}){
  const quote:LocationTariffEvidence={orderId,orderRevision:order.revision,quoteId:'q1',tariffRevision:'t1',
    location:{lat:59.95,lng:30.4,regionId:'spb',zoneId:'spb'},callOut:opts.priceDelta?120000:100000,
    currency:'RUB',issuedAtMs:100,expiresAtMs:1000,verified:true};
  const p=proposeLocationChange(order,quote,proposalId,200)!;
  let current=structuredClone(order),applied:string|null=null,clockIndex=0;
  const calls:string[]=[];
  const row=()=>({id:orderId,client_id:ownerId,performer_id:performerId,status:current.status,service:current.service,
    lat:current.location.lat,lng:current.location.lng,zone_id:current.location.zoneId,call_out_amount:current.agreedCallOut});
  const q={
    async one(sql:string,args:unknown[]=[]){
      if(sql.startsWith('select id,client_id')){
        calls.push(sql.includes('client_id=$2')?'order_lock':'order_verify');
        return opts.foreign|| (args.length===2&&args[1]!==ownerId)?null:row();
      }
      if(sql.startsWith('select order_id,proposal_id')){
        calls.push('proposal_lock');return {order_id:orderId,proposal_id:proposalId,proposal_digest:p.digest,
          order_revision:p.orderRevision,authority_epoch:'epoch-1',proposal:structuredClone(p),
          event_count:opts.count??2,retired_ms:opts.retired?'1000':null,applied_ms:applied,expires_ms:'1000'};
      }
      if(sql.includes('clock_timestamp()')){calls.push('clock');return {ms:opts.clock?.[clockIndex++]??'400'};}
      if(sql.startsWith('update order_location_proposals')){calls.push('marker');
        if(opts.markerConflict)return null;
        applied=String(args[2]);return {proposal_id:proposalId};}
      throw new Error('unexpected one '+sql);
    },
    async query(sql:string){
      calls.push('history');assert.match(sql,/order by sequence limit 4/);
      const a={sequence:1,request_id:'request-01',actor_id:ownerId,role:'owner',action:'approve',proposal_digest:p.digest,at_ms:'250'};
      const b={sequence:2,request_id:'request-02',actor_id:performerId,role:'performer',action:'approve',proposal_digest:p.digest,at_ms:'260'};
      if(opts.eventMode==='missing')return [a];
      if(opts.eventMode==='cancel')return [a,{...b,action:'cancel'}];
      if(opts.eventMode==='duplicate')return [a,{...a,sequence:2}];
      if(opts.eventMode==='wrong_actor')return [a,{...b,actor_id:ownerId}];
      if(opts.eventMode==='reverse_time')return [a,{...b,at_ms:'249'}];
      if(opts.eventMode==='wrong_digest')return [a,{...b,proposal_digest:'f'.repeat(64)}];
      return [a,b];
    }
  } as unknown as Queryable;
  const db={driver:opts.driver??'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    calls.push('tx');const old=structuredClone(current),marker=applied;
    try{return await fn(q);}catch(e){current=old;applied=marker;calls.push('rollback');throw e;}
  }} as Db;
  const adapters:LocationApplyAdapters={
    async authorize(){calls.push('authorize');return {actorId:ownerId,ownerAuthorized:true,epoch:opts.epoch??'epoch-1',
      order:structuredClone(current),quote:structuredClone(quote),financialDigest:'b'.repeat(64),
      noFinancialChangeVerified:!opts.financialDenied};},
    async write(_,proposal){calls.push('write');current={...current,revision:opts.staleRevision?'r1':'r2',
      location:opts.writeMismatch?current.location:{...proposal.nextLocation}};},
    async verify(){calls.push('verify');return {actorId:ownerId,ownerAuthorized:true,epoch:'epoch-1',
      order:structuredClone(current),financialDigest:(opts.postMismatch?'c':'b').repeat(64),noFinancialChangeVerified:true};}
  };
  return {gate:new OrderLocationApplyGate(db,adapters,opts.enabled??true),p,calls,current:()=>current,applied:()=>applied};
}
test('same-price proposal with both approvals writes and marks exactly once',async()=>{
  const f=fixture();assert.deepEqual(await f.gate.apply(scope,f.p.digest),{kind:'applied',proposalId});
  assert.deepEqual(f.calls,['tx','order_lock','proposal_lock','authorize','history','clock','write','order_verify','verify','clock','marker','clock']);
  assert.deepEqual(f.current().location,f.p.nextLocation);assert.equal(f.applied(),'400');
  assert.equal((await f.gate.apply(scope,f.p.digest)).kind,'blocked');
  assert.equal(f.calls.filter(c=>c==='write').length,1);
});
test('disabled, mini, malformed scope and foreign owner do not write',async()=>{
  for(const f of [fixture({enabled:false}),fixture({driver:'mini'})]){
    assert.equal((await f.gate.apply(scope,f.p.digest)).kind,'blocked');assert.deepEqual(f.calls,[]);
  }
  const f=fixture();assert.equal((await f.gate.apply({...scope,actorId:performerId},f.p.digest)).kind,'blocked');
  assert.equal((await f.gate.apply(scope,'invalid')).kind,'blocked');assert.ok(!f.calls.includes('write'));
});
test('price change, unverified financial invariants, changed epoch and retired proposal are blocked',async()=>{
  for(const opts of [{priceDelta:true},{financialDenied:true},{epoch:'epoch-2'},{retired:true},{foreign:true}]){
    const f=fixture(opts);assert.equal((await f.gate.apply(scope,f.p.digest)).kind,'blocked');
    assert.ok(!f.calls.includes('write'));
  }
});
test('exactly two complete distinct approvals with monotonic time required',async()=>{
  const modes=['missing','cancel','duplicate','wrong_actor','reverse_time','wrong_digest'] as const;
  for(const eventMode of modes){const f=fixture({eventMode});
    assert.equal((await f.gate.apply(scope,f.p.digest)).kind,'blocked');assert.ok(!f.calls.includes('write'));}
  for(const count of [0,1,3]){const f=fixture({count});assert.equal((await f.gate.apply(scope,f.p.digest)).kind,'blocked');}
});
test('post-write order mismatch, stale revision, financial mismatch roll back',async()=>{
  for(const opts of [{writeMismatch:true},{staleRevision:true},{postMismatch:true}]){
    const f=fixture(opts);await assert.rejects(f.gate.apply(scope,f.p.digest),/location_apply_/);
    assert.deepEqual(f.current(),order);assert.equal(f.applied(),null);assert.ok(f.calls.includes('rollback'));
  }
});
test('expiry and observed clock reversal before or after marker roll back',async()=>{
  for(const clock of [['400','1000'],['400','399'],['400','500','1000'],['400','500','499']]){
    const f=fixture({clock});await assert.rejects(f.gate.apply(scope,f.p.digest),/location_apply_expired/);
    assert.deepEqual(f.current(),order);assert.equal(f.applied(),null);
  }
  const f=fixture({clock:['1000']});assert.equal((await f.gate.apply(scope,f.p.digest)).kind,'blocked');
  assert.ok(!f.calls.includes('write'));
});
test('applied marker failure rolls back canonical write and no success is returned',async()=>{
  const f=fixture({markerConflict:true});await assert.rejects(f.gate.apply(scope,f.p.digest),/marker_conflict/);
  assert.deepEqual(f.current(),order);assert.equal(f.applied(),null);
});
