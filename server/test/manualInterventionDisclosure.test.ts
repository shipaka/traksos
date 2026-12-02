import assert from 'node:assert/strict';
import test from 'node:test';
import {readInterventionOwnerReport as read,type InterventionReleasePolicy,interventionReleaseDigest} from '../src/services/manualInterventionDisclosure.ts';
import type {AuthorizedInterventionReader,SnapshotPage} from '../src/services/manualInterventionSnapshot.ts';

const scope={scopeId:'owner-scope',fromMs:100,toMs:200};
const metadata={scope,releaseId:'approved-cohort-1',minimumCell:3,snapshotRevision:'r1',sources:['orders']};
const approved=(n=10,k=4)=>({...metadata,aggregateDigest:interventionReleaseDigest(metadata,n,k)});
const grant=approved();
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
    assert.deepEqual(await read(scope,reader(n,k),policy({authorize:async()=>approved(n,k)})),hidden);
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

test('unapproved revision or source manifest rejected before page reads',async()=>{
  let pages=0;
  for(const manifest of [{scope,revision:'r2',sources:['orders']},{scope,revision:'r1',sources:['orders','payments']},{scope,revision:'r1',sources:['orders','orders']}]){
    const r={...reader(),open:async()=>manifest,page:async()=>{pages++;throw new Error('unexpected');}};
    assert.deepEqual(await read(scope,r,policy()),hidden);
  }
  assert.equal(pages,0);
});
test('same revision with different aggregate cannot reuse approval',async()=>{
  assert.deepEqual(await read(scope,reader(10,5),policy()),hidden);
  assert.deepEqual(await read(scope,reader(11,4),policy()),hidden);
});
test('malformed digest and missing revision rejected before open',async()=>{
  let opened=0;
  const r={...reader(),open:async()=>{opened++;return null;}};
  for(const g of [{...grant,aggregateDigest:'invalid'},{...grant,snapshotRevision:''},{...grant,sources:[]}])
    assert.deepEqual(await read(scope,r,policy({authorize:async()=>g})),hidden);
  assert.equal(opened,0);
});
test('digest binds scope, release, threshold and sources; source order immaterial',()=>{
  const base={...metadata,sources:['orders','payments']};
  const d=interventionReleaseDigest(base,10,4);
  assert.equal(d,interventionReleaseDigest({...base,sources:['payments','orders']},10,4));
  for(const m of [{...base,releaseId:'other'},{...base,minimumCell:4},{...base,scope:{...scope,toMs:201}},{...base,snapshotRevision:'r2'},{...base,sources:['orders']}])
    assert.notEqual(interventionReleaseDigest(m,10,4),d);
});
test('source authority revoked during final policy check suppresses release',async()=>{
  let allowed=true;
  const r={...reader(),stillAuthorized:async()=>allowed};
  const p=policy({stillAuthorized:async(g)=>{assert.equal(g.snapshotRevision,'r1');assert.equal(g.aggregateDigest,grant.aggregateDigest);allowed=false;return true;}});
  assert.deepEqual(await read(scope,r,p),hidden);
});
