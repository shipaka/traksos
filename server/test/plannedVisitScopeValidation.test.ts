import test from 'node:test';
import assert from 'node:assert/strict';
import {checkScope,checkShared,checkScopeDecision} from '../../web/src/screens/plannedVisitScopeValidation.ts';
import {checkQuote} from '../../web/src/screens/plannedVisitEstimateValidation.ts';
import type {Negotiation} from '../../web/src/screens/plannedVisitNegotiationValidation.ts';
const id='00000000-0000-4000-8000-000000000001',quoteId='00000000-0000-4000-8000-000000000002',scopeId='00000000-0000-4000-8000-000000000003';
const startsAt='2099-12-07T08:00:00.000Z',endsAt='2099-12-07T10:00:00.000Z';
const row:Negotiation={kind:'planned_negotiation',id,intentId:id,performerId:id,version:2,service:'diag',startsAt,endsAt,requestedStartsAt:startsAt,requestedEndsAt:endsAt,status:'selected',side:'owner',bookingConfirmed:false,orderCreated:false};
const site={regionId:'spb',zoneId:'spb',address:'Санкт-Петербург, тест',tier:'eco'} as const;
const snapshot={site,service:'diag',startsAt,currency:'RUB',unit:'kopecks',tariff:{zoneId:'spb',zoneName:'СПб',km:0,roadKm:0,base:100000,road:0,callOut:100000,hour:200000,night:false,group:false},feePct:5,clientFee:5000,callOutWithFee:105000,preliminary:true,includesWork:false,includesParts:false,financialConsent:false};
const quote=checkQuote({kind:'planned_estimate',reservationId:id,quoteId,version:2,snapshot,financialConsent:false,bookingConfirmed:false,orderCreated:false},row,site);
const scope={kind:'planned_scope',reservationId:id,version:2,scopeId,quoteId,description:'Проверить электрооборудование',decision:'pending',snapshot,capacity:{overlap:false,activeJob:false,availabilityVerified:false,slotReserved:false},financialConsent:false,bookingConfirmed:false,orderCreated:false};
test('shared scope is bound to the exact selected revision and acknowledged snapshot',()=>{
  assert.equal(checkShared(scope,row,quote,scope.description).scopeId,scopeId);
  assert.throws(()=>checkShared({...scope,version:3},row,quote,scope.description));
  assert.throws(()=>checkShared({...scope,description:'Другие работы'},row,quote,scope.description));
  assert.throws(()=>checkScope(scope,{...row,status:'cancelled'}));
});
test('capacity can report known conflict but never reserved or guaranteed availability',()=>{
  const conflict=checkScope({...scope,capacity:{...scope.capacity,overlap:true}},row);
  assert.equal(conflict.kind==='planned_scope'&&conflict.capacity.overlap,true);
  assert.throws(()=>checkScope({...scope,capacity:{...scope.capacity,slotReserved:true}},row));
  assert.throws(()=>checkScope({...scope,capacity:{...scope.capacity,availabilityVerified:true}},row));
  assert.throws(()=>checkScope({...scope,financialConsent:true},row));
});
test('master decision must match exact scope, quote, work description and requested outcome',()=>{
  const prior=checkShared(scope,row,quote,scope.description);
  assert.equal(checkScopeDecision({...scope,decision:'accepted'},row,prior,true).decision,'accepted');
  assert.throws(()=>checkScopeDecision({...scope,decision:'declined'},row,prior,true));
  assert.throws(()=>checkScopeDecision({...scope,decision:'accepted',scopeId:id},row,prior,true));
  assert.throws(()=>checkScopeDecision({...scope,decision:'accepted',snapshot:{...snapshot,tariff:{...snapshot.tariff,hour:300000}}},row,prior,true));
});
