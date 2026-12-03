import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildDistantBookingSpan} from '../src/domain/sosDistantBookingPlan.ts';
import {SosDistantBookingPlan} from '../src/services/sosDistantBookingPlan.ts';
import type {DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {SosDistantExecutionReadiness,DistantLockedReadiness} from '../src/services/sosDistantExecutionReadiness.ts';
import type {Schedule} from '../src/domain/schedule.ts';

const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const terms:DistantOfferTerms={offerId:id(1),orderId:id(2),customerId:id(3),performerId:id(4),
  revision:1,searchGeneration:'8',service:'electric',pricingSnapshotId:id(5),callOutTotalKopecks:210000,
  currency:'RUB',offeredAt:'2026-12-03T08:00:00.000Z',expiresAt:'2026-12-03T09:00:00.000Z',
  arrivalFrom:'2026-12-04T08:00:00.000Z',arrivalTo:'2026-12-04T10:00:00.000Z',roadEtaMinutes:60};
const raw={terms,prepareAt:'2026-12-04T06:30:00.000Z',departureAt:'2026-12-04T07:00:00.000Z',
  arrivalAt:'2026-12-04T08:00:00.000Z',workEndsAt:'2026-12-04T12:00:00.000Z',
  verifiedAt:'2026-12-03T08:01:00.000Z',validUntil:'2026-12-03T08:50:00.000Z'};
const now=new Date('2026-12-03T08:20:00.000Z');
test('booking plan covers preparation, travel and work instead of only arrival window',()=>{
  assert.deepEqual(buildDistantBookingSpan(terms,raw,now),{startsAt:raw.prepareAt,endsAt:raw.workEndsAt,
    departureAt:raw.departureAt,arrivalAt:raw.arrivalAt,preparationMinutes:30,travelMinutes:60,workAndBufferMinutes:240});
});
test('booking plan rejects changed offer, stale evidence, impossible and overlong spans',()=>{
  for(const candidate of [null,{...raw,terms:{...terms,revision:2}},
    {...raw,terms:{...terms,callOutTotalKopecks:220000}},
    {...raw,validUntil:now.toISOString()},{...raw,verifiedAt:'2026-12-03T08:30:00.000Z'},
    {...raw,arrivalAt:terms.arrivalTo},{...raw,arrivalAt:raw.departureAt},
    {...raw,prepareAt:raw.arrivalAt},{...raw,workEndsAt:raw.arrivalAt},
    {...raw,workEndsAt:'2026-12-07T08:00:00.000Z'}, {...raw,extra:true}])
    assert.equal(buildDistantBookingSpan(terms,candidate,now),null);
  assert.equal(buildDistantBookingSpan(terms,raw,new Date(terms.expiresAt)),null);
});
function fixture(){
  let proof:DistantLockedReadiness={state:'ready_for_review',checkedAt:now.toISOString(),terms};
  let plan:unknown=raw,conflicting=false,busy=false,reserved=false;
  let schedule:Schedule|null={on:true,days:{mon:true,tue:true,wed:true,thu:true,fri:true,sat:false,sun:false},
    from:'09:00',to:'18:00',phoneTo:'20:00'};
  const calls:string[]=[];let plannerReads=0;let finalClock=now,clocks=0;
  const q={one:async(sql:string)=>{
    calls.push(sql);
    if(sql.includes('clock_timestamp()'))return {now:++clocks===1?now:finalClock};
    if(sql.includes('from performer_profiles'))return {schedule};
    if(sql.includes('from performer_time_reservations'))return conflicting?{ok:1}:null;
    throw Error('Unexpected SQL '+sql);
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{clocks=0;return fn(q);}} as unknown as Db;
  const readiness={inspectLocked:async(actual:Queryable)=>{assert.equal(actual,q);return proof;}} as unknown as SosDistantExecutionReadiness;
  const service=new SosDistantBookingPlan(db,readiness,{readVerifiedPlan:async(actual,t)=>{
    assert.equal(actual,q);assert.equal(t,terms);plannerReads++;return plan;
  }},{busyWith:async()=>busy,hasUpcomingReservation:async()=>reserved});
  return {service,calls,reads:()=>plannerReads,setProof:(v:DistantLockedReadiness)=>proof=v,
    setPlan:(v:unknown)=>plan=v,setConflict:(v:boolean)=>conflicting=v,setBusy:(v:boolean)=>busy=v,
    setReserved:(v:boolean)=>reserved=v,setSchedule:(v:Schedule|null)=>schedule=v,setClock:(v:Date)=>finalClock=v};
}
const actor={id:terms.customerId,bearer:'a'.repeat(43)};
test('planning is same-transaction and stops before provider read when readiness blocked',async()=>{
  const f=fixture();
  f.setProof({state:'payment_review_required',checkedAt:now.toISOString()});
  assert.deepEqual(await f.service.inspect(actor,terms.orderId),{kind:'blocked',reason:'payment_review_required'});
  assert.equal(f.reads(),0);
  f.setProof({state:'ready_for_review',checkedAt:now.toISOString()});
  assert.deepEqual(await f.service.inspect(actor,terms.orderId),{kind:'blocked',reason:'plan_missing_or_changed'});
});
test('canonical calendar/profile locks and schedule gate the full interval without writes',async()=>{
  const f=fixture(),inspect=()=>f.service.inspect(actor,terms.orderId);
  assert.equal((await inspect()).kind,'plan_for_review');
  assert.ok(f.calls.some(s=>s.includes('for update')&&s.includes('performer_profiles')));
  assert.ok(f.calls.some(s=>s.includes('reserved_span && tstzrange')));
  f.setConflict(true);assert.deepEqual(await inspect(),{kind:'blocked',reason:'calendar_conflict'});
  f.setConflict(false);f.setBusy(true);assert.deepEqual(await inspect(),{kind:'blocked',reason:'calendar_conflict'});
  f.setBusy(false);f.setReserved(true);assert.deepEqual(await inspect(),{kind:'blocked',reason:'calendar_conflict'});
  f.setReserved(false);
  f.setSchedule({on:true,days:{mon:true,tue:true,wed:true,thu:true,fri:true,sat:false,sun:false},
    from:'10:00',to:'18:00',phoneTo:'20:00'});
  assert.deepEqual(await inspect(),{kind:'blocked',reason:'schedule_conflict'});
  assert.ok(f.calls.every(s=>!/^\s*(insert|update|delete)\b/i.test(s)));
});
test('planning rechecks proof expiry after calendar checks',async()=>{
  const f=fixture();
  f.setClock(new Date(raw.validUntil));
  assert.deepEqual(await f.service.inspect(actor,terms.orderId),{kind:'blocked',reason:'plan_missing_or_changed'});
});
