import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPrice,checkPriceProposal,checkPriceReview} from '../../web/src/screens/plannedVisitPriceValidation.ts';
import type {Negotiation} from '../../web/src/screens/plannedVisitNegotiationValidation.ts';
import {checkScope,type Shared} from '../../web/src/screens/plannedVisitScopeValidation.ts';
const id='00000000-0000-4000-8000-000000000001',quoteId='00000000-0000-4000-8000-000000000002',scopeId='00000000-0000-4000-8000-000000000003',priceId='00000000-0000-4000-8000-000000000004';
const startsAt='2099-12-07T08:00:00.000Z',endsAt='2099-12-07T10:00:00.000Z';
const row:Negotiation={kind:'planned_negotiation',id,intentId:id,performerId:id,version:2,service:'diag',startsAt,endsAt,requestedStartsAt:startsAt,requestedEndsAt:endsAt,status:'selected',side:'owner',bookingConfirmed:false,orderCreated:false};
const capacity={overlap:false,activeJob:false,availabilityVerified:false,slotReserved:false};
const snapshot={site:{regionId:'spb',zoneId:'spb',address:'Санкт-Петербург, тест',tier:'eco'},service:'diag',startsAt,currency:'RUB',unit:'kopecks',tariff:{zoneId:'spb',zoneName:'СПб',km:0,roadKm:0,base:100000,road:0,callOut:100000,hour:200000,night:false,group:false},feePct:5,clientFee:5000,callOutWithFee:105000,preliminary:true,includesWork:false,includesParts:false,financialConsent:false};
const scope=checkScope({kind:'planned_scope',reservationId:id,version:2,scopeId,quoteId,description:'Проверить электрооборудование',decision:'accepted',snapshot,capacity,financialConsent:false,bookingConfirmed:false,orderCreated:false},row) as Shared;
const buffers={prepMinutes:20,travelMinutes:40,afterMinutes:30};
const proposal={scopeId,quoteId,service:'diag',currency:'RUB',unit:'kopecks',workIncluded:false,partsIncluded:false,limits:{usual:100000,floor:85000,ceil:130000},minPrep:20,feePct:5,interval:{startsAt:'2099-12-07T07:00:00.000Z',endsAt:'2099-12-07T10:30:00.000Z',...buffers},amount:{callOut:120000,hour:200000,clientFee:6000,callOutWithFee:126000}};
const price={kind:'planned_price',reservationId:id,version:2,priceId,reviewed:false,proposal,capacity,financialConsent:false,bookingConfirmed:false,orderCreated:false};
test('price readback matches scope, selected interval and actual proposed amount',()=>{
  assert.equal(checkPriceProposal(price,row,scope,120000,buffers).priceId,priceId);
  assert.throws(()=>checkPriceProposal(price,row,scope,110000,buffers));
  assert.throws(()=>checkPrice(price,row,{...scope,decision:'pending'}));
  assert.throws(()=>checkPrice({...price,proposal:{...proposal,interval:{...proposal.interval,startsAt}}},row,scope));
});
test('reject incorrectly computed fee, invented availability or booking',()=>{
  assert.throws(()=>checkPrice({...price,proposal:{...proposal,amount:{...proposal.amount,clientFee:5000,callOutWithFee:125000}}},row,scope));
  assert.throws(()=>checkPrice({...price,capacity:{...capacity,slotReserved:true}},row,scope));
  assert.throws(()=>checkPrice({...price,financialConsent:true},row,scope));
});
test('owner review must preserve price ID and the whole proposal',()=>{
  const prior=checkPriceProposal(price,row,scope,120000,buffers);
  assert.equal(checkPriceReview({...price,reviewed:true},row,scope,prior).reviewed,true);
  assert.throws(()=>checkPriceReview({...price,reviewed:true,priceId:id},row,scope,prior));
  assert.throws(()=>checkPriceReview({...price,reviewed:true,proposal:{...proposal,amount:{...proposal.amount,hour:250000}}},row,scope,prior));
});
