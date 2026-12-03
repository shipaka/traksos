import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SosDistantScheduledBridge} from '../src/services/sosDistantScheduledBridge.ts';
import {SosDistantScheduledProjection} from '../src/services/sosDistantScheduledProjection.ts';
import {scheduledPlanDigest} from '../src/domain/sosDistantScheduledLifecycle.ts';
import type {DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';
import type {DistantBookingSpan} from '../src/domain/sosDistantBookingPlan.ts';
import type {SosDistantBookingPlan} from '../src/services/sosDistantBookingPlan.ts';
import type {Db,Queryable} from '../src/db/index.ts';
const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const terms:DistantOfferTerms={offerId:id(1),orderId:id(2),customerId:id(3),performerId:id(4),
  revision:1,searchGeneration:'8',service:'electric',pricingSnapshotId:id(5),callOutTotalKopecks:210000,
  currency:'RUB',offeredAt:'2026-12-03T08:00:00.000Z',expiresAt:'2026-12-03T09:00:00.000Z',
  arrivalFrom:'2026-12-04T08:00:00.000Z',arrivalTo:'2026-12-04T10:00:00.000Z',roadEtaMinutes:60};
const span:DistantBookingSpan={startsAt:'2026-12-04T06:30:00.000Z',endsAt:'2026-12-04T12:00:00.000Z',
  departureAt:'2026-12-04T07:00:00.000Z',arrivalAt:'2026-12-04T08:00:00.000Z',
  preparationMinutes:30,travelMinutes:60,workAndBufferMinutes:240};
const digest=scheduledPlanDigest(terms,span),actor={id:terms.customerId,bearer:'a'.repeat(43)};
function fixture(){
  let order={id:terms.orderId,client_id:terms.customerId,performer_id:null as string|null,status:'no_performer'};
  let reservation:null|{id:string;status:string;performer_id:string;client_id:string;order_id:string;sos_distant_plan_digest:string}=null;
  let live=true,enabled=true,approved=true,link=true,events=0;
  let inserts=0;const calls:string[]=[];
  const now=new Date('2026-12-03T08:30:00.000Z');
  const q={one:async(sql:string,p:unknown[])=>{
    calls.push(sql);
    if(sql.includes('from orders'))return {...order};
    if(sql.includes('from sessions'))return live?{ok:1}:null;
    if(sql.includes('from performer_time_reservations'))return reservation?{...reservation}:null;
    if(sql.includes('clock_timestamp()'))return {now};
    if(sql.includes('insert into performer_time_reservations')){
      inserts++;
      assert.equal(p[0],terms.orderId);assert.equal(p[3],span.startsAt);assert.equal(p[4],span.endsAt);
      assert.equal(p[10],digest);
      reservation={id:id(6),status:'confirmed',performer_id:terms.performerId,client_id:actor.id,
        order_id:terms.orderId,sos_distant_plan_digest:digest};
      return {id:reservation.id};
    }
    throw Error('Unexpected SQL '+sql);
  },query:async(sql:string)=>{
    calls.push(sql);
    if(sql.includes('insert into performer_time_reservation_events')){events++;return [];}
    throw Error('Unexpected query');
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const oldOrder={...order},oldReservation=reservation,oldEvents=events;
    try{return await fn(q);}catch(e){order=oldOrder;reservation=oldReservation;events=oldEvents;throw e;}
  }} as unknown as Db;
  const plan={inspectLocked:async(actual:Queryable)=>{assert.equal(actual,q);return {kind:'plan_for_review',terms,span,checkedAt:now.toISOString()};}} as unknown as SosDistantBookingPlan;
  const service=new SosDistantScheduledBridge(db,plan,{enabled:async()=>enabled,
    readExactApprovals:async(actual,t,s,d)=>{assert.equal(actual,q);assert.equal(t,terms);assert.equal(s,span);
      return approved?{digest:d,ownerConfirmedAt:'2026-12-03T08:10:00.000Z',performerConfirmedAt:'2026-12-03T08:15:00.000Z'}:null;},
    linkScheduledOrder:async(actual,t,s,r)=>{assert.equal(actual,q);assert.equal(r,id(6));
      if(link)order={...order,performer_id:t.performerId,status:'scheduled'};}});
  return {service,calls,inserts:()=>inserts,events:()=>events,order:()=>order,reservation:()=>reservation,
    setLive:(v:boolean)=>live=v,setEnabled:(v:boolean)=>enabled=v,setApproved:(v:boolean)=>approved=v,setLink:(v:boolean)=>link=v};
}
test('candidate conversion requires exact approval and canonical linked order, with idempotent replay',async()=>{
  const f=fixture(),confirm=()=>f.service.confirm(actor,terms.orderId,digest);
  f.setApproved(false);await assert.rejects(confirm(),{status:409});assert.equal(f.inserts(),0);
  f.setApproved(true);f.setLink(false);await assert.rejects(confirm(),{status:409});
  assert.equal(f.reservation(),null);assert.equal(f.events(),0);assert.equal(f.order().status,'no_performer');
  f.setLink(true);assert.deepEqual(await confirm(),{kind:'scheduled',reservationId:id(6),replayed:false});
  assert.deepEqual(await confirm(),{kind:'scheduled',reservationId:id(6),replayed:true});
  assert.equal(f.events(),1);assert.equal(f.inserts(),2);
});
test('foreign, stale-session and disabled requests cannot create a reservation',async()=>{
  const f=fixture();
  await assert.rejects(f.service.confirm({...actor,id:id(99)},terms.orderId,digest),{status:403});
  f.setLive(false);await assert.rejects(f.service.confirm(actor,terms.orderId,digest),{status:401});
  f.setLive(true);f.setEnabled(false);await assert.rejects(f.service.confirm(actor,terms.orderId,digest),{status:409});
  assert.equal(f.inserts(),0);
});
test('linked projection is scoped and reports an expired interval as review, not work completed',async()=>{
  let found=true;const db={driver:'pg',query:async(sql:string,p:unknown[])=>{
    assert.match(sql,/s.token_hash=\$1/);assert.match(sql,/o.id=\$3/);
    assert.deepEqual(p.slice(1),[actor.id,terms.orderId]);
    return found?[{reservation_id:id(6),order_id:terms.orderId,starts_at:span.startsAt,ends_at:span.endsAt,
      reservation_status:'confirmed',order_status:'scheduled',assigned_matches:true,side:'owner',
      agreement_version:1,now:new Date(span.endsAt)}]:[];
  }} as unknown as Db;
  const svc=new SosDistantScheduledProjection(db);
  const x=await svc.inspect(actor,terms.orderId);
  assert.equal(x.phase,'review_required');assert.ok(x.reviewActions.includes('cancel'));
  found=false;await assert.rejects(svc.inspect(actor,terms.orderId),{status:403});
});
