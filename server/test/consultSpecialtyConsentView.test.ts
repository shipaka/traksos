import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leaseQuote,type QuoteContext} from '../../web/src/screens/consultSpecialtyQuoteView.ts';
import {liveReceipt,liveReview,reviewKey,consentNotice,type ReceiptGrant,type ReviewPresentation} from '../../web/src/screens/consultSpecialtyConsentView.ts';
const actor='00000000-0000-4000-8000-000000000001',client='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',quoteId='00000000-0000-4000-8000-000000000004';
const scope={actorId:actor,clientId:client};
const grant:ReceiptGrant={scope,sessionMarker:'s1',generation:'g1'};
const context:QuoteContext={actorId:actor,sessionMarker:'s1',generation:'g1',vehicleId:vehicle,specialty:'electric'};
const lease=leaseQuote({kind:'quote',quoteId,vehicleId:vehicle,specialty:'electric',tariffRevision:'r1',total:95000,issuedAt:1000,expiresAt:11000},context,900,1200,100,400,200)!;
const review:ReviewPresentation={terms:{context,scope,quoteId,termsRevision:'t1',approved:true},lease,skewMs:200,
  specialtyLabel:'Электрика',vehicleLabel:'Тягач',description:'Проверить зарядку',paymentLabel:'По условиям заказа',offerLabel:'Версия 1'};
test('review requires exact active scope and complete terms',()=>{
  assert.ok(reviewKey(review,grant,1200,400));
  assert.equal(reviewKey({...review,description:''},grant,1200,400),null);
  assert.equal(reviewKey({...review,terms:{...review.terms,quoteId:vehicle}},grant,1200,400),null);
  assert.equal(reviewKey(review,{...grant,scope:{actorId:actor,clientId:vehicle}},1200,400),null);
});
test('checkbox binding changes on any displayed term or revision change',()=>{
  assert.equal(liveReview(review,{...review,paymentLabel:'Другая оплата'},grant,1200,400),false);
  assert.equal(liveReview(review,{...review,terms:{...review.terms,termsRevision:'t2'}},grant,1200,400),false);
  assert.equal(liveReview(review,structuredClone(review),grant,1200,400),true);
});
test('expired quote and backwards clock cannot be reviewed',()=>{
  assert.equal(reviewKey(review,grant,11000,10000),null);
  assert.equal(reviewKey(review,grant,1199,400),null);
  assert.equal(reviewKey(review,grant,1200,399),null);
});
test('receipt permission is independent of quote expiry but bound to session and generation',()=>{
  assert.equal(liveReceipt(grant,structuredClone(grant)),true);
  assert.equal(liveReceipt(grant,{...grant,sessionMarker:'s2'}),false);
  assert.equal(liveReceipt(grant,{...grant,generation:'g2'}),false);
  assert.equal(liveReceipt(null,null),false);
});
test('ambiguous and blocked results never claim a failed order or payment',()=>{
  assert.match(consentNotice({kind:'unknown'}),/не подтверждён/);
  assert.match(consentNotice({kind:'blocked'}),/предыдущего/);
  assert.match(consentNotice({kind:'recorded',orderId:quoteId}),/не подтверждение оплаты/);
});
