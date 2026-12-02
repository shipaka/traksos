import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StoQuoteDecisionCoordinator,makeStoQuoteDecision,type StoQuoteDecisionBasis} from '../../web/src/screens/stoCatalogQuoteDecision.ts';
import type {StoQuoteScope,StoQuoteView} from '../../web/src/screens/stoCatalogQuoteView.ts';

const scope:StoQuoteScope={actorId:'12345678-1234-4234-8234-123456789abc',
  bookingId:'22345678-1234-4234-8234-123456789abc',centerId:'32345678-1234-4234-8234-123456789abc',
  side:'customer',sessionEpoch:'s1',authorityEpoch:'a1'};
const value:Extract<StoQuoteView,{kind:'catalog'}>={kind:'catalog',centerId:scope.centerId,bookingId:scope.bookingId,
  bookingStatus:'diagnostics',status:'sent',decisionAvailable:true,version:3,fingerprint:'a'.repeat(64),
  catalogRevision:'r1',lines:[],work:100,parts:200,total:300,knownTax:0,taxComplete:false};
const basis:StoQuoteDecisionBasis={scope,value,receivedAt:100};
const ack={centerId:scope.centerId,bookingId:scope.bookingId,version:3,fingerprint:value.fingerprint,status:'accepted'};
const accepted:StoQuoteDecisionBasis={scope,receivedAt:200,value:{...value,status:'accepted',decisionAvailable:false}};
test('only explicit fresh exact customer consent constructs decision',()=>{
  assert.deepEqual(makeStoQuoteDecision(scope,basis,101,'accepted',true),{
    centerId:scope.centerId,version:3,fingerprint:value.fingerprint,decision:'accepted'});
  assert.equal(makeStoQuoteDecision(scope,basis,101,'rejected',true).decision,'rejected');
  assert.throws(()=>makeStoQuoteDecision(scope,basis,101,'accepted',false));
  assert.throws(()=>makeStoQuoteDecision(scope,basis,30100,'accepted',true));
});
test('foreign epoch, station and closed or already decided estimate cannot consent',()=>{
  for(const s of [{...scope,authorityEpoch:'a2'},{...scope,sessionEpoch:'s2'},{...scope,side:'station' as const}])
    assert.throws(()=>makeStoQuoteDecision(s,basis,101,'accepted',true));
  for(const v of [{...value,bookingStatus:'closed'},{...value,status:'accepted' as const},{...value,decisionAvailable:false}])
    assert.throws(()=>makeStoQuoteDecision(scope,{...basis,value:v},101,'accepted',true));
});
test('outstanding command blocks duplicate and conflicting decision',()=>{
  const c=new StoQuoteDecisionCoordinator();
  const first=c.begin(scope,basis,101,'accepted',true);
  assert.throws(()=>c.begin(scope,basis,102,'rejected',true));
  assert.throws(()=>c.retry(scope,true));
  assert.equal(c.snapshot()?.attempt,first.attempt);
  assert.equal(Object.isFrozen(first.body),true);
});
test('uncertain retry preserves exact immutable body and requires same scope and explicit consent',()=>{
  const c=new StoQuoteDecisionCoordinator(),p=c.begin(scope,basis,101,'accepted',true);
  c.uncertain(p.attempt);
  assert.throws(()=>c.retry(scope,false));
  assert.throws(()=>c.retry({...scope,sessionEpoch:'s2'},true));
  const next=c.retry(scope,true);
  assert.equal(next.body,p.body);
  assert.notEqual(next.attempt,p.attempt);
  assert.equal(c.settle(p.attempt,ack,150),false);
  c.uncertain(p.attempt);assert.equal(c.snapshot()?.phase,'sending');
});
test('wrong acknowledgement never confirms decision',()=>{
  for(const bad of [{...ack,version:4},{...ack,fingerprint:'b'.repeat(64)},
    {...ack,status:'rejected'},{...ack,bookingId:scope.centerId},null]){
    const c=new StoQuoteDecisionCoordinator(),p=c.begin(scope,basis,101,'accepted',true);
    assert.equal(c.settle(p.attempt,bad,150),false);assert.equal(c.snapshot()?.phase,'uncertain');
  }
});
test('confirmation requires later fresh exact GET; successor does not erase pending',()=>{
  const c=new StoQuoteDecisionCoordinator(),p=c.begin(scope,basis,101,'accepted',true);
  assert.equal(c.settle(p.attempt,ack,150),true);
  assert.equal(c.reconcile(scope,{...accepted,receivedAt:149},200),false);
  assert.equal(c.reconcile(scope,{...accepted,value:{...value,version:4}},201),false);
  assert.equal(c.reconcile(scope,accepted,30200),false);
  assert.equal(c.reconcile(scope,accepted,201),true);
  assert.equal(c.snapshot(),null);
});
test('matching GET cannot silently resolve uncertain operation without exact ACK',()=>{
  const c=new StoQuoteDecisionCoordinator(),p=c.begin(scope,basis,101,'accepted',true);
  c.uncertain(p.attempt);
  assert.equal(c.reconcile(scope,accepted,201),false);
  assert.equal(c.snapshot()?.phase,'uncertain');
});
test('coordinator subscriptions observe transitions and can unsubscribe',()=>{
  const c=new StoQuoteDecisionCoordinator();let count=0;
  const unsubscribe=c.subscribe(()=>count++);
  const p=c.begin(scope,basis,101,'accepted',true);
  c.uncertain(p.attempt);unsubscribe();
  c.retry(scope,true);assert.equal(count,2);
});
