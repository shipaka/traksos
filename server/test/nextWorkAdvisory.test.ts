import test from 'node:test';
import assert from 'node:assert/strict';
import {decideNextWorkAdvisory, type NextWorkSnapshot, type NextWorkPolicy} from '../src/domain/nextWorkAdvisory.ts';

const now=10000;
const policy:NextWorkPolicy={enabled:true,maxSnapshotAgeMs:1000,completionWindowMs:3000};
const fixture=():NextWorkSnapshot=>({
  observedAtMs:9900,
  completion:{orderId:'completed-1',performerId:'master-1',status:'completed',completedAtMs:9500},
  performer:{id:'master-1',active:true,optedIn:true,lineStatus:'online',paused:false,busy:false,hasConflictingReservation:false},
  offers:[{orderId:'new-1',offerId:'offer-1',performerId:'master-1',orderStatus:'searching',
    offerStatus:'available',eligible:true,validUntilMs:11000,alreadyNotified:false}],
});
const decide=(s=fixture(),p=policy)=>decideNextWorkAdvisory(s,p,now);
test('explicit opt-in; disabled policy has no recommendation',()=>{
  assert.deepEqual(decide(fixture(),{...policy,enabled:false}),{kind:'skip',reason:'disabled'});
  const s=fixture(); s.performer.optedIn=false;
  assert.deepEqual(decide(s),{kind:'skip',reason:'availability'});
});
test('owned current completion and current availability required',()=>{
  for(const patch of [{busy:true},{paused:true},{hasConflictingReservation:true},{active:false},{lineStatus:'on_job'}]){
    const s=fixture(); Object.assign(s.performer,patch);
    assert.deepEqual(decide(s),{kind:'skip',reason:'availability'});
  }
  for(const patch of [{performerId:'other'},{status:'awaiting_confirmation'},{completedAtMs:10001},{completedAtMs:6000}]){
    const s=fixture();Object.assign(s.completion,patch);
    assert.deepEqual(decide(s),{kind:'skip',reason:'completion'});
  }
});
test('stale and future snapshots cannot generate advice',()=>{
  for(const t of [8999,10001]){
    const s=fixture();s.observedAtMs=t;
    assert.deepEqual(decide(s),{kind:'skip',reason:'stale'});
  }
});
test('only live, eligible, unsent offer for own performer can be suggested',()=>{
  for(const patch of [{performerId:'other'},{eligible:false},{alreadyNotified:true},{validUntilMs:now},
    {orderStatus:'accepted'},{offerStatus:'unavailable'},{orderId:'completed-1'}]){
    const s=fixture();Object.assign(s.offers[0]!,patch);
    assert.deepEqual(decide(s),{kind:'skip',reason:'no_offer'});
  }
});
test('single canonical offer and stable dedup across different completions',()=>{
  const s=fixture();
  s.offers=[...s.offers,{...s.offers[0]!,offerId:'offer-2',orderId:'new-2'}];
  const expected={kind:'advisory',performerId:'master-1',orderId:'new-1',offerId:'offer-1',dedupKey:'next-work:v1:master-1:offer-1'};
  assert.deepEqual(decide(s),expected);
  s.completion.orderId='completed-2';
  assert.deepEqual(decide(s),expected);
});
test('ambiguous duplicate evidence fails closed',()=>{
  const s=fixture();s.offers=[...s.offers,{...s.offers[0]!,eligible:false}];
  assert.deepEqual(decide(s),{kind:'skip',reason:'invalid'});
});
