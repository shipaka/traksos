import test from 'node:test';
import assert from 'node:assert/strict';
import {plannedCheckoutBlockers} from '../src/domain/plannedCheckoutReadiness.ts';
import {checkReadiness} from '../../web/src/screens/plannedVisitCheckoutValidation.ts';
const input={reviewed:true,capacity:{overlap:false,activeJob:false},terms:{published:true,ownerAccepted:true,performerAccepted:true}};
const mandatory=['financial_consent_required','live_payment_unavailable','scheduled_checkout_unreleased'];
const expected={reservationId:'r',version:2,priceId:'p'};
const receipt={kind:'planned_checkout_readiness',...expected,blockers:plannedCheckoutBlockers(input),driverOrigin:false,approvalReason:null,checkedAt:'2026-12-06T15:00:00Z',
  canCreateOrder:false,bookingConfirmed:false,orderCreated:false,financialConsent:false,livePaymentReady:false};
test('even complete preliminary conditions do not authorize actual booking or payment',()=>{
  assert.deepEqual(plannedCheckoutBlockers(input),mandatory);
  assert.deepEqual(checkReadiness(receipt,expected).blockers,mandatory);
});
test('all current price, capacity and terms blockers remain distinct',()=>{
  assert.deepEqual(plannedCheckoutBlockers({reviewed:false,capacity:{overlap:true,activeJob:true},terms:{published:false,ownerAccepted:false,performerAccepted:false}}),
    ['price_review_required','confirmed_overlap','active_job','offers_missing','owner_terms_required','performer_terms_required',...mandatory]);
});
test('owner receipt must match exact version and stay fail closed',()=>{
  assert.throws(()=>checkReadiness({...receipt,priceId:'other'},expected));
  assert.throws(()=>checkReadiness({...receipt,version:3},expected));
  assert.throws(()=>checkReadiness({...receipt,canCreateOrder:true},expected));
  assert.throws(()=>checkReadiness({...receipt,livePaymentReady:true},expected));
  assert.throws(()=>checkReadiness({...receipt,blockers:[]},expected));
  assert.throws(()=>checkReadiness({...receipt,blockers:[...mandatory,mandatory[0]]},expected));
  assert.throws(()=>checkReadiness({...receipt,blockers:[...mandatory,'unknown']},expected));
});
test('fleet reason is displayed only for driver-origin request',()=>{
  assert.equal(checkReadiness({...receipt,driverOrigin:true,approvalReason:'всё через владельца'},expected).approvalReason,'всё через владельца');
  assert.throws(()=>checkReadiness({...receipt,approvalReason:'всё через владельца'},expected));
});
