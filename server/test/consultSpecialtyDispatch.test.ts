import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import { type Candidate } from '../src/domain/dispatch.ts';
import { estimate } from '../src/domain/pricing.ts';
import { defaultSettings } from '../src/domain/defaults.ts';
import { classifyConsultDispatch, rankConsultDispatch, lockedConsultDispatchGate } from '../src/services/consultSpecialtyDispatch.ts';

const id='00000000-0000-4000-8000-000000000001';
const quoteId='00000000-0000-4000-8000-000000000002';
const master='00000000-0000-4000-8000-000000000003';
const owner='00000000-0000-4000-8000-000000000004';
const vehicle='00000000-0000-4000-8000-000000000005';
const base=estimate(defaultSettings.pricing,{service:'consult',tier:'eco',zoneId:'phone',night:false,group:false});
const frozen={...base,consultSpecialty:'electric',consultQuoteId:quoteId,consultTariffRevision:'r1'};
const order={service:'consult',brand:'Scania',lat:null,lng:null,group_trip:false,estimate:frozen};
function candidate(user_id:string,specialties:string[],extra:Partial<Candidate>={}):Candidate{
  return {user_id,kind:'master',specialties,brands:{},is_priority:false,paused:false,line_status:'online',verification:'approved',
    lat:null,lng:null,rating:5,accepts_group:true,user_status:'active',...extra};
}
const opts={radiusKm:100,maxCandidates:10,cashDebtLimit:10000,now:new Date('2026-12-01T10:00:00Z')};

test('specialty metadata is exact, legacy consultation is distinct',()=>{
  assert.equal(classifyConsultDispatch(order).kind,'specialty');
  assert.equal(classifyConsultDispatch({...order,estimate:base}).kind,'legacy');
  assert.equal(classifyConsultDispatch({...order,service:'air',estimate:{}}).kind,'ordinary');
  for(const changed of [{consultSpecialty:null},{consultQuoteId:'bad'},{consultTariffRevision:''},{base:123},{hour:100},{group:true},{callOut:0}]){
    assert.equal(classifyConsultDispatch({...order,estimate:{...frozen,...changed}}).kind,'invalid');
  }
  assert.equal(classifyConsultDispatch({...order,service:'air'}).kind,'invalid');
});
test('only exact specialty, preserving existing ranking and exclusions',()=>{
  const candidates=[
    candidate('wrong',['air'],{is_priority:true}),
    candidate('multi',['air','electric'],{is_priority:true}),
    candidate('paused',['electric'],{paused:true}),
    candidate('refuses',['electric'],{brands:{Scania:'refuse'}}),
    candidate('ordinary',['electric']),
    candidate('excluded',['electric']),
  ];
  assert.deepEqual(rankConsultDispatch(order,candidates,{...opts,exclude:new Set(['excluded'])}).map(x=>x.user_id),['multi','ordinary']);
});
test('legacy ranking remains unchanged and incomplete specialty metadata never falls back',()=>{
  const candidates=[candidate('air',['air']),candidate('electric',['electric'])];
  assert.equal(rankConsultDispatch({...order,estimate:base},candidates,opts).length,2);
  assert.deepEqual(rankConsultDispatch({...order,estimate:{...base,consultQuoteId:quoteId}},candidates,opts),[]);
});
function fixture(){
  let o:any={...order,id,status:'searching',client_id:owner,created_by:owner,vehicle_id:vehicle,performer_id:null,client_fee_pct:'0.00',is_sos:false};
  let link:any={id:quoteId,order_id:id,client_id:owner,actor_id:owner,vehicle_id:vehicle,specialty:'electric',tariff_revision:'r1',total:frozen.callOut,consumed_ms:'1234'};
  let p:any={user_id:master,kind:'master',specialties:['electric','air']};
  let active=true;
  const calls:string[]=[];
  const q={async one(sql:string){
    calls.push(sql);
    if(sql.includes('from performer_profiles'))return p;
    if(sql.includes('from orders'))return o;
    if(sql.includes('from consult_specialty_quotes'))return link;
    if(sql.includes('from users'))return active?{id:master}:null;
    throw new Error('unexpected SQL');
  }} as unknown as Queryable;
  return {q,calls,run:()=>lockedConsultDispatchGate(q,id,master),
    patchOrder:(v:object)=>{o={...o,...v};},patchLink:(v:object)=>{link={...link,...v};},
    patchProfile:(v:object)=>{p={...p,...v};},removeLink:()=>{link=null;},disable:()=>{active=false;}};
}
test('locked gate validates exact consumed quote, current profile and active master',async()=>{
  const f=fixture();assert.equal(await f.run(),'specialty_allowed');
  assert.ok(f.calls[0].includes('for share'));assert.ok(f.calls[1].includes('for update'));
  assert.ok(f.calls[2].includes('for share'));assert.ok(f.calls[3].includes('delete_requested_at is null'));
});
test('removed specialty, wrong kind or disabled user rejects stale invitation',async()=>{
  for(const patch of [{specialties:['air']},{kind:'tow'},{specialties:null}]){
    const f=fixture();f.patchProfile(patch);assert.equal(await f.run(),'denied');
  }
  const f=fixture();f.disable();assert.equal(await f.run(),'denied');
});
test('mismatched quote link or scope cannot authorize an offer or acceptance',async()=>{
  for(const patch of [{total:1},{tariff_revision:'r2'},{vehicle_id:null},{actor_id:master},{specialty:'air'},{consumed_ms:null}]){
    const f=fixture();f.patchLink(patch);assert.equal(await f.run(),'denied');
  }
  const f=fixture();f.removeLink();assert.equal(await f.run(),'denied');
});
test('pending owner approval, assigned order or extra fee never qualifies',async()=>{
  for(const patch of [{status:'awaiting_owner'},{performer_id:master},{client_fee_pct:'5.00'},{is_sos:true}]){
    const f=fixture();f.patchOrder(patch);assert.equal(await f.run(),'denied');
  }
});
test('erased estimate markers cannot turn linked order into legacy or other service',async()=>{
  const f=fixture();f.patchOrder({estimate:base});assert.equal(await f.run(),'denied');
  const g=fixture();g.patchOrder({service:'air',estimate:{}});assert.equal(await g.run(),'denied');
  const h=fixture();h.patchOrder({estimate:base});h.removeLink();assert.equal(await h.run(),'legacy');
  const i=fixture();i.patchOrder({service:'air',estimate:{}});i.removeLink();assert.equal(await i.run(),'ordinary');
});
