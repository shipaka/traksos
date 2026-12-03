import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateDistantConsent, type DistantConsentContext, type DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';

const id = (n: number) => '11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const terms: DistantOfferTerms = {
  offerId:id(1),orderId:id(2),customerId:id(3),performerId:id(4),
  searchGeneration:'123',revision:1,service:'electric',pricingSnapshotId:id(5),
  callOutTotalKopecks:450000,currency:'RUB',
  offeredAt:'2026-12-03T08:00:00.000Z',expiresAt:'2026-12-03T09:00:00.000Z',
  arrivalFrom:'2026-12-04T08:00:00.000Z',arrivalTo:'2026-12-04T10:00:00.000Z',
  roadEtaMinutes:null,
};
const ctx: DistantConsentContext = {
  orderId:terms.orderId,customerId:terms.customerId,orderStatus:'no_performer',
  service:'electric',isSos:true,searchGeneration:terms.searchGeneration,
  customerMayDecide:true,performerEligible:true,pricingSnapshotCurrent:true,
  featureEnabled:true,now:new Date('2026-12-03T08:10:00.000Z'),
};
const submit = (t:unknown=terms, decision='accept') => ({terms:t,decision,explicitlyConfirmed:true});
const run = (c:Partial<DistantConsentContext>={}, s:unknown=submit(), t:unknown=terms) =>
  evaluateDistantConsent({...ctx,...c},t,s);

test('explicit consent to next-day offer records intent, not assignment or payment',()=>{
  assert.deepEqual(run(),{kind:'accepted_intent',terms,decidedAt:ctx.now.toISOString()});
  assert.equal(terms.roadEtaMinutes,null);
  assert.deepEqual(run({performerEligible:false,pricingSnapshotCurrent:false},submit(terms,'decline')),
    {kind:'declined_intent',terms,decidedAt:ctx.now.toISOString()});
});
test('all displayed terms, revision and proposal identity must match',()=>{
  for(const changed of [
    {...terms,revision:2},{...terms,service:'tow'},{...terms,offerId:id(8)},{...terms,performerId:id(8)},
    {...terms,callOutTotalKopecks:450001},{...terms,pricingSnapshotId:id(8)},
    {...terms,arrivalTo:'2026-12-04T11:00:00.000Z'},{...terms,roadEtaMinutes:99},
    {...terms,expiresAt:'2026-12-03T08:30:00.000Z'},
  ]) assert.deepEqual(run({},submit(changed)),{kind:'rejected',reason:'offer_changed'});
});
test('no automatic or implicit approval and no unknown fields',()=>{
  for(const request of [{terms,decision:'accept'},{...submit(),explicitlyConfirmed:false},
    {...submit(),autoPick:true},submit(terms,'auto'),submit({...terms,charge:true})])
    assert.deepEqual(run({},request),{kind:'rejected',reason:'invalid'});
});
test('cancelled, retried or replaced search cannot accept a stale proposal',()=>{
  for(const c of [{orderStatus:'cancelled'},{orderStatus:'searching'},
    {orderStatus:'accepted'},{searchGeneration:'124'},{orderId:id(9)},
    {isSos:false},{service:'consult'},{service:'tow'}] as const)
    assert.deepEqual(run(c),{kind:'rejected',reason:'search_changed'});
});
test('live authorization, availability and pricing are required',()=>{
  assert.deepEqual(run({customerId:id(9)}),{kind:'rejected',reason:'not_authorized'});
  assert.deepEqual(run({customerMayDecide:false}),{kind:'rejected',reason:'not_authorized'});
  assert.deepEqual(run({featureEnabled:false}),{kind:'rejected',reason:'disabled'});
  assert.deepEqual(run({performerEligible:false}),{kind:'rejected',reason:'unavailable'});
  assert.deepEqual(run({pricingSnapshotCurrent:false}),{kind:'rejected',reason:'pricing_changed'});
});
test('expired at boundary, future-dated and malformed terms are rejected',()=>{
  for(const now of [terms.expiresAt,'2026-12-03T07:59:59.999Z'])
    assert.deepEqual(run({now:new Date(now)}),{kind:'rejected',reason:'expired'});
  for(const bad of [{...terms,callOutTotalKopecks:-1},
    {...terms,callOutTotalKopecks:1.2},{...terms,roadEtaMinutes:0},
    {...terms,arrivalTo:terms.arrivalFrom},{...terms,arrivalFrom:terms.offeredAt},
    {...terms,expiresAt:'2026-02-30T09:00:00.000Z'}])
    assert.deepEqual(run({},submit(bad),bad),{kind:'rejected',reason:'invalid'});
});
