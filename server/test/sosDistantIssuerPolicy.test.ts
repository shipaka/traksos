import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultSettings} from '../src/domain/defaults.ts';
import {calculateDistantCompensation,type DistantCompensationInput} from '../src/domain/sosDistantCompensation.ts';
import {fitsDistantArrivalWindow,createDistantAvailability} from '../src/services/sosDistantAvailability.ts';
import {readCanonicalDistantQuote,readApprovedDistantQuote} from '../src/services/sosDistantCanonicalQuote.ts';
import {SosDistantGrantIssuer} from '../src/services/sosDistantGrantIssuer.ts';
import type {DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';
import type {Db,Queryable} from '../src/db/index.ts';

const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const input:DistantCompensationInput={usualCallOutKopecks:1000000,performerCallOutKopecks:1000000,
  clientFeePct:5,offerFloor:.85,offerCeil:1.3,fees:structuredClone(defaultSettings.fees),
  priority:false,orderCreatedAt:new Date('2026-12-01T10:00:00Z'),commissionOverridePct:null};
test('existing fee cap, frozen client rate, priority and campaign precedence',()=>{
  assert.deepEqual(calculateDistantCompensation(input),{grossCallOutKopecks:1000000,clientFeeKopecks:50000,
    customerTotalKopecks:1050000,performerCommissionKopecks:50000,performerNetCallOutKopecks:950000});
  const high={...input,usualCallOutKopecks:20000000,performerCallOutKopecks:20000000};
  assert.equal(calculateDistantCompensation(high)?.clientFeeKopecks,500000);
  assert.equal(calculateDistantCompensation(high)?.performerCommissionKopecks,500000);
  assert.equal(calculateDistantCompensation({...input,priority:true})?.performerCommissionKopecks,0);
  assert.equal(calculateDistantCompensation({...input,priority:true,commissionOverridePct:2})?.performerCommissionKopecks,20000);
  assert.equal(calculateDistantCompensation({...input,fees:{...input.fees,freeUntil:'2026-12-02'}})?.performerCommissionKopecks,0);
  assert.equal(calculateDistantCompensation({...input,performerCallOutKopecks:1500000}),null);
  assert.equal(calculateDistantCompensation({...input,commissionOverridePct:101}),null);
});
test('arrival window uses existing Moscow schedule, including end boundary and phone-only hours',()=>{
  const schedule={on:true,days:{mon:true,tue:true,wed:true,thu:true,fri:true,sat:false,sun:false},
    from:'09:00',to:'18:00',phoneTo:'20:00'};
  const d=(s:string)=>new Date(s);
  assert.equal(fitsDistantArrivalWindow(schedule,d('2026-12-04T06:00:00Z'),d('2026-12-04T15:00:00Z')),true);
  assert.equal(fitsDistantArrivalWindow(schedule,d('2026-12-04T06:00:00Z'),d('2026-12-04T15:01:00Z')),false);
  assert.equal(fitsDistantArrivalWindow(schedule,d('2026-12-05T06:00:00Z'),d('2026-12-05T07:00:00Z')),false);
  assert.equal(fitsDistantArrivalWindow(schedule,d('2026-12-04T06:00:00Z'),d('2026-12-07T07:00:00Z')),false);
});
const terms:DistantOfferTerms={offerId:id(1),orderId:id(2),customerId:id(3),performerId:id(4),
  searchGeneration:'8',revision:1,service:'electric',pricingSnapshotId:id(5),callOutTotalKopecks:1050000,
  currency:'RUB',offeredAt:'2026-12-03T08:00:00.000Z',expiresAt:'2026-12-03T09:00:00.000Z',
  arrivalFrom:'2026-12-04T08:00:00.000Z',arrivalTo:'2026-12-04T10:00:00.000Z',roadEtaMinutes:null};
function fixture(){
  const order={id:terms.orderId,client_id:terms.customerId,created_by:terms.customerId,service:'electric',
    status:'no_performer',is_sos:true,performer_id:null,estimate:{callOut:1000000},client_fee_pct:'5',
    commission_pct_override:null,created_at:'2026-12-01T10:00:00Z',brand:null,cargo:null,group_trip:false,verified_only:false};
  const profile={status:'active',deleted_at:null,roles:['master'],kind:'master',specialties:['electric'],
    paused:false,verification:'approved',brands:null,extras:null,accepts_group:false,schedule:null,is_priority:false};
  let stored:{terms:unknown;compensation:unknown;gross:string}|null=null;
  let grant:{terms:unknown;revoked_at:string|null}|null=null;
  let fee=5,debt='0';
  const calls:string[]=[];
  const q={one:async(sql:string)=>{
    calls.push(sql);
    if(sql.includes('from orders'))return order;
    if(sql.includes('from users u join performer_profiles')||sql.includes('select is_priority'))return profile;
    if(sql.includes('from performer_blocks'))return null;
    if(sql.includes('from ledger_entries'))return {debt};
    if(sql.includes('from order_events'))return {id:'8'};
    if(sql.includes('from sos_distant_offer_decisions'))return null;
    if(sql.includes('clock_timestamp() as now'))return {now:new Date('2026-12-03T08:30:00Z')};
    if(sql.includes('from sos_distant_price_snapshots'))return stored;
    if(sql.includes('from sos_distant_performer_grants'))return grant;
    throw Error('Unexpected SQL '+sql);
  },query:async(sql:string,p:unknown[]=[])=>{
    calls.push(sql);
    if(sql.includes('select key,value'))return [{key:'fees',value:{performerCommissionPct:fee}}];
    if(sql.includes('insert into sos_distant_price_snapshots'))stored={terms:JSON.parse(String(p[6])),compensation:JSON.parse(String(p[7])),gross:String(p[5])};
    if(sql.includes('insert into sos_distant_performer_grants'))grant={terms:JSON.parse(String(p[4])),revoked_at:null};
    if(sql.includes('update sos_distant_performer_grants')&&grant)grant.revoked_at='2026-12-03T08:30:00Z';
    return [];
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {q,db,calls,setFee:(v:number)=>{fee=v;},setDebt:(v:string)=>{debt=v;}};
}
test('availability reuses canonical busy/reservation methods and rejects excessive debt',async()=>{
  const f=fixture();let busy=false,reserved=false;
  const gate=createDistantAvailability({busyWith:async()=>busy,hasUpcomingReservation:async()=>reserved});
  assert.equal(await gate(f.q,terms),true);
  busy=true;assert.equal(await gate(f.q,terms),false);
  busy=false;reserved=true;assert.equal(await gate(f.q,terms),false);
  reserved=false;f.setDebt('300001');assert.equal(await gate(f.q,terms),false);
  assert.ok(f.calls.some(s=>s.includes('for update of p')));
});
test('issuer requires independent authorization and stores exact economics; changed policy invalidates quote',async()=>{
  const f=fixture();let authorized=false;
  const issuer=new SosDistantGrantIssuer(f.db,{enabled:async()=>true,authorizeIssue:async()=>authorized,
    authorizeRevocation:async()=>authorized,lockAvailability:async()=>true});
  await assert.rejects(issuer.issue(terms,1000000),{status:409});
  assert.ok(!f.calls.some(s=>s.includes('insert into sos_distant_price_snapshots')));
  authorized=true;
  assert.equal((await readCanonicalDistantQuote(f.q,terms,1000000))?.compensation.performerNetCallOutKopecks,950000);
  assert.deepEqual(await issuer.issue(terms,1000000),{kind:'issued',replayed:false});
  assert.deepEqual(await issuer.issue(terms,1000000),{kind:'issued',replayed:true});
  assert.equal(f.calls.filter(s=>s.includes('insert into sos_distant_price_snapshots')).length,1);
  assert.ok(await readApprovedDistantQuote(f.q,terms));
  f.setFee(10);assert.equal(await readApprovedDistantQuote(f.q,terms),null);
  await assert.rejects(issuer.issue(terms,1000000),{status:409});
  assert.deepEqual(await issuer.revoke(terms.orderId,terms.offerId,1),{kind:'revoked',replayed:false});
  assert.deepEqual(await issuer.revoke(terms.orderId,terms.offerId,1),{kind:'revoked',replayed:true});
});
