import {test} from 'node:test';
import assert from 'node:assert/strict';
import {distantExecutionState,localCallOutHoldCovers,type DistantExecutionFacts,type CallOutHoldFacts} from '../src/domain/sosDistantExecutionReadiness.ts';
import {SosDistantExecutionReadiness} from '../src/services/sosDistantExecutionReadiness.ts';
import {registerSosDistantExecutionRoutes} from '../src/http/sosDistantExecutionRoutes.ts';
import {Router} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';

const yes:DistantExecutionFacts={currentSearch:true,acceptedIntent:true,validExactOffer:true,
  performerEligible:true,priceCurrent:true,paymentMethodAllowed:true,verifiedPaymentCoverage:true,approvedBookingPolicy:true};
test('readiness is an ordered observation, not an assignment or authorization',()=>{
  assert.equal(distantExecutionState(yes),'ready_for_review');
  assert.equal(distantExecutionState({...yes,currentSearch:false}),'search_closed');
  assert.equal(distantExecutionState({...yes,acceptedIntent:false}),'awaiting_consent');
  assert.equal(distantExecutionState({...yes,validExactOffer:false}),'offer_unavailable');
  assert.equal(distantExecutionState({...yes,performerEligible:false}),'offer_unavailable');
  assert.equal(distantExecutionState({...yes,priceCurrent:false}),'quote_changed');
  assert.equal(distantExecutionState({...yes,paymentMethodAllowed:false}),'payment_unavailable');
  assert.equal(distantExecutionState({...yes,verifiedPaymentCoverage:false}),'payment_review_required');
  assert.equal(distantExecutionState({...yes,approvedBookingPolicy:false}),'booking_review_required');
});
const hold:CallOutHoldFacts={method:'online',kind:'call_out',status:'held',provider:'fixture',
  providerBound:true,amount:200000,clientFee:10000,total:210000,cancellationPending:false};
test('local hold must reconcile, cover total and have no cancellation/capture plan',()=>{
  assert.equal(localCallOutHoldCovers(hold,210000),true);
  assert.equal(localCallOutHoldCovers(hold,210001),false);
  for(const invalid of [{...hold,method:'cash'},{...hold,status:'captured'},{...hold,providerBound:false},
    {...hold,cancellationPending:true},{...hold,total:210001},{...hold,amount:NaN}])
    assert.equal(localCallOutHoldCovers(invalid,210000),false);
});
const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const actor={id:id(3),bearer:'a'.repeat(43)};
const terms:DistantOfferTerms={offerId:id(1),orderId:id(2),customerId:actor.id,performerId:id(4),
  revision:1,searchGeneration:'8',service:'electric',pricingSnapshotId:id(5),callOutTotalKopecks:210000,
  currency:'RUB',offeredAt:'2026-12-03T08:00:00.000Z',expiresAt:'2026-12-03T09:00:00.000Z',
  arrivalFrom:'2026-12-04T08:00:00.000Z',arrivalTo:'2026-12-04T10:00:00.000Z',roadEtaMinutes:null};
function fixture(){
  let live=true,accepted=true,available=true,price=true,method=true,bank=false,booking=false,pending=false;
  const calls:string[]=[];
  const q={one:async(sql:string)=>{
    calls.push(sql);
    if(sql.includes('from orders'))return {id:terms.orderId,client_id:actor.id,service:'electric',status:'no_performer',
      is_sos:true,performer_id:null,payment_method:'online'};
    if(sql.includes('from sessions'))return live?{ok:1}:null;
    if(sql.includes('from order_events'))return {id:'8'};
    if(sql.includes('from sos_distant_offer_decisions'))return accepted?
      {terms,offer_id:terms.offerId,revision:'1',customer_id:actor.id,decided_at:'2026-12-03T08:10:00Z'}:null;
    if(sql.includes('from sos_distant_offer_versions'))return {revision:'1'};
    if(sql.includes('clock_timestamp() as now'))return {now:new Date('2026-12-03T08:20:00Z')};
    if(sql.includes('from payment_cancel_intents'))return pending?{ok:1}:null;
    throw Error('Unexpected SQL '+sql);
  },query:async(sql:string)=>{
    calls.push(sql);
    if(sql.includes('from payments'))return [{id:id(6),method:'online',kind:'call_out',status:'held',provider:'fixture',
      provider_payment_id:'fixture-1',amount:200000,client_fee:10000,total:210000}];
    throw Error('Unexpected query');
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const service=new SosDistantExecutionReadiness(db,{enabled:async()=>true,
    verifyProposal:async()=>({performerEligible:available,pricingSnapshotCurrent:price})},
    {paymentMethodAllowed:async()=>method,verifyCurrentHold:async()=>bank,verifyBookingPolicy:async()=>booking});
  return {service,calls,setLive:(v:boolean)=>live=v,setAccepted:(v:boolean)=>accepted=v,
    setAvailable:(v:boolean)=>available=v,setPrice:(v:boolean)=>price=v,setMethod:(v:boolean)=>method=v,
    setBank:(v:boolean)=>bank=v,setBooking:(v:boolean)=>booking=v,setPending:(v:boolean)=>pending=v};
}
test('owner readiness needs independent payment and booking evidence even with local held row',async()=>{
  const f=fixture(),inspect=()=>f.service.inspect(actor,terms.orderId);
  assert.equal((await inspect()).state,'payment_review_required');
  f.setBank(true);assert.equal((await inspect()).state,'booking_review_required');
  f.setBooking(true);assert.deepEqual(await inspect(),{state:'ready_for_review',checkedAt:'2026-12-03T08:20:00.000Z'});
  f.setPending(true);assert.equal((await inspect()).state,'payment_review_required');
  f.setPending(false);f.setMethod(false);assert.equal((await inspect()).state,'payment_unavailable');
  f.setMethod(true);f.setPrice(false);assert.equal((await inspect()).state,'quote_changed');
  f.setPrice(true);f.setAvailable(false);assert.equal((await inspect()).state,'offer_unavailable');
  f.setAccepted(false);assert.equal((await inspect()).state,'awaiting_consent');
  assert.ok(f.calls.every(sql=>!/^\s*(insert|update|delete)\b/i.test(sql)));
});
test('readiness denied for foreign owner or missing session; route default-off and no mutations',async()=>{
  const f=fixture();
  await assert.rejects(f.service.inspect({...actor,id:id(99)},terms.orderId),{status:403});
  f.setLive(false);await assert.rejects(f.service.inspect(actor,terms.orderId),{status:401});
  const router=new Router(),path='/api/orders/'+terms.orderId+'/distant-offers/readiness';
  registerSosDistantExecutionRoutes(router);
  assert.equal(router.match('GET',path),null);
  registerSosDistantExecutionRoutes(router,{enabled:true,readiness:f.service});
  assert.ok(router.match('GET',path));
  assert.equal(router.match('POST',path),null);
});
