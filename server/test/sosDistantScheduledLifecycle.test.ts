import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scheduledPhase,scheduledActions,scheduledPlanDigest,exactScheduledApproval,scheduledMoveReview} from '../src/domain/sosDistantScheduledLifecycle.ts';
import type {DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';
import type {DistantBookingSpan} from '../src/domain/sosDistantBookingPlan.ts';
const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const terms:DistantOfferTerms={offerId:id(1),orderId:id(2),customerId:id(3),performerId:id(4),
  revision:1,searchGeneration:'8',service:'electric',pricingSnapshotId:id(5),callOutTotalKopecks:210000,
  currency:'RUB',offeredAt:'2026-12-03T08:00:00.000Z',expiresAt:'2026-12-03T09:00:00.000Z',
  arrivalFrom:'2026-12-04T08:00:00.000Z',arrivalTo:'2026-12-04T10:00:00.000Z',roadEtaMinutes:60};
const span:DistantBookingSpan={startsAt:'2026-12-04T06:30:00.000Z',endsAt:'2026-12-04T12:00:00.000Z',
  departureAt:'2026-12-04T07:00:00.000Z',arrivalAt:'2026-12-04T08:00:00.000Z',
  preparationMinutes:30,travelMinutes:60,workAndBufferMinutes:240};
const now=new Date('2026-12-03T08:30:00Z');
const facts={orderStatus:'scheduled',reservationStatus:'confirmed',assignedPerformerMatches:true,
  startsAt:span.startsAt,endsAt:span.endsAt,now};
test('clock changes presentation but never creates assignment or completion',()=>{
  assert.equal(scheduledPhase(facts),'scheduled');
  assert.equal(scheduledPhase({...facts,now:new Date(span.startsAt)}),'dispatch_due');
  assert.equal(scheduledPhase({...facts,now:new Date(span.endsAt)}),'review_required');
  assert.equal(scheduledPhase({...facts,orderStatus:'working',now:new Date(span.endsAt)}),'in_progress');
  assert.equal(scheduledPhase({...facts,orderStatus:'completed',reservationStatus:'completed'}),'completed');
  assert.equal(scheduledPhase({...facts,orderStatus:'cancelled',reservationStatus:'cancelled'}),'cancelled');
  assert.equal(scheduledPhase({...facts,orderStatus:'no_performer'}),'inconsistent');
  assert.equal(scheduledPhase({...facts,assignedPerformerMatches:false}),'inconsistent');
});
test('owner can cancel a scheduled appointment; clock never grants automatic dispatch',()=>{
  assert.ok(scheduledActions('scheduled','owner').includes('cancel'));
  assert.ok(scheduledActions('dispatch_due','owner').includes('cancel'));
  assert.ok(scheduledActions('dispatch_due','performer').includes('begin_dispatch'));
  assert.deepEqual(scheduledActions('dispatch_due','system'),['request_review']);
  assert.deepEqual(scheduledActions('scheduled','system'),[]);
  assert.deepEqual(scheduledActions('inconsistent','owner'),[]);
});
test('approval binds exact full-span and financial snapshot, requires both timely receipts',()=>{
  const digest=scheduledPlanDigest(terms,span);
  const a={digest,ownerConfirmedAt:'2026-12-03T08:10:00.000Z',performerConfirmedAt:'2026-12-03T08:15:00.000Z'};
  assert.equal(exactScheduledApproval(a,digest,terms,span,now),true);
  assert.notEqual(scheduledPlanDigest({...terms,callOutTotalKopecks:220000},span),digest);
  assert.notEqual(scheduledPlanDigest(terms,{...span,workAndBufferMinutes:241}),digest);
  for(const raw of [null,{...a,digest:'0'.repeat(64)},{...a,ownerConfirmedAt:null},
    {...a,performerConfirmedAt:'2026-12-03T08:31:00.000Z'},{...a,ownerConfirmedAt:'2026-12-03T07:59:00.000Z'}])
    assert.equal(exactScheduledApproval(raw,digest,terms,span,now),false);
  assert.equal(exactScheduledApproval(a,digest,terms,span,new Date(terms.expiresAt)),false);
});
test('replacement never releases old interval on stale revision or missing current evidence',()=>{
  const f={phase:'scheduled' as const,currentVersion:1,expectedVersion:1,originalStartsAt:span.startsAt,
    replacement:span,now,exactReplacementApproved:true,replacementAvailable:true,paymentStillValid:true};
  assert.equal(scheduledMoveReview(f),'replacement_for_atomic_review');
  for(const bad of [{...f,expectedVersion:2},{...f,exactReplacementApproved:false},
    {...f,replacementAvailable:false},{...f,paymentStillValid:false},{...f,now:new Date(span.startsAt)}])
    assert.equal(scheduledMoveReview(bad),'preserve_original');
});
