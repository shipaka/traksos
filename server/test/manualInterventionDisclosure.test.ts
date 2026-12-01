import assert from 'node:assert/strict';
import test from 'node:test';
import {readInterventionOwnerReport as read,type InterventionReleasePolicy} from '../src/services/manualInterventionDisclosure.ts';
import type {AuthorizedInterventionReader,SnapshotPage} from '../src/services/manualInterventionSnapshot.ts';

const scope={scopeId:'owner-scope',fromMs:100,toMs:200};
const grant={scope,releaseId:'approved-cohort-1',minimumCell:3};
const policy=(p:Partial<InterventionReleasePolicy>={}):InterventionReleasePolicy=>({
  authorize:async()=>grant,stillAuthorized:async()=>true,...p
});
function reader(n=10,k=4,p:Partial<SnapshotPage>={}):AuthorizedInterventionReader{
  const page:SnapshotPage={scope,revision:'r1',source:'orders',cursor:null,nextCursor:null,
    operationCoverage:'complete',eventCoverage:'complete',
    operations:Array.from({length:n},(_,i)=>({source:'orders',operationId:String(i),kind:'order',startedAtMs:100})),
    interventions:Array.from({length:k},(_,i)=>({source:'orders',operationId:String(i),eventId:String(i),occurredAtMs:150,reason:'manual_review',result:'resolved',measuredMinutes:5})),...p};
  return {open:async()=>({scope,revision:'r1',sources:['orders']}),page:async()=>page,stillAuthorized:async()=>true};
}
const hidden={status:'not_available'};
test('approved complete cohort returns only aggregate rate and denominator',async()=>{
  assert.deepEqual(await read(scope,reader(),policy()),{status:'available',operations:10,interventionRateBps:4000});
});
test('small numerator, small complement, and zero cohort all suppressed',async()=>{
  for(const [n,k] of [[10,2],[10,8],[0,0],[10,0],[10,10],[5,3]] as const)
    assert.deepEqual(await read(scope,reader(n,k),policy()),hidden);
});
test('partial and unavailable snapshots indistinguishable from suppressed cells',async()=>{
  for(const p of [{eventCoverage:'partial'},{operationCoverage:'unavailable'}] as const)
    assert.deepEqual(await read(scope,reader(10,4,p),policy()),hidden);
});
test('denied or mismatched release never opens source',async()=>{
  let opened=0;
  const r={...reader(),open:async()=>{opened++;return null;}};
  for(const g of [null,{...grant,scope:{...scope,fromMs:101}},{...grant,minimumCell:1},{...grant,minimumCell:NaN},{...grant,releaseId:''}])
    assert.deepEqual(await read(scope,r,policy({authorize:async()=>g})),hidden);
  assert.equal(opened,0);
});
test('final release revocation and exception suppress output',async()=>{
  assert.deepEqual(await read(scope,reader(),policy({stillAuthorized:async()=>false})),hidden);
  assert.deepEqual(await read(scope,reader(),policy({stillAuthorized:async()=>{throw new Error('private');}})),hidden);
});
test('reader revocation after aggregation still blocks release',async()=>{
  assert.deepEqual(await read(scope,{...reader(),stillAuthorized:async()=>false},policy()),hidden);
});
test('caller mutation cannot change grant binding during await',async()=>{
  const requested={...scope};
  const r=await read(requested,reader(),policy({authorize:async()=>{requested.scopeId='foreign';return grant;},
    stillAuthorized:async(g)=>g.scope.scopeId===scope.scopeId&&g.releaseId===grant.releaseId}));
  assert.deepEqual(r,{status:'available',operations:10,interventionRateBps:4000});
});
