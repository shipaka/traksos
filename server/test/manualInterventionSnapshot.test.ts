import assert from 'node:assert/strict';
import test from 'node:test';
import {readManualInterventionMetrics as read,type AuthorizedInterventionReader,type SnapshotPage} from '../src/services/manualInterventionSnapshot.ts';

const scope={scopeId:'admin-scope',fromMs:100,toMs:200};
const revision='snapshot-1';
const base:SnapshotPage={scope,revision,source:'orders',cursor:null,nextCursor:null,
  operationCoverage:'complete',eventCoverage:'complete',
  operations:[{source:'orders',operationId:'1',kind:'order',startedAtMs:100}],
  interventions:[{source:'orders',operationId:'1',eventId:'a',occurredAtMs:150,reason:'manual_review',result:'resolved',measuredMinutes:5}]};
const reader=(overrides:Partial<AuthorizedInterventionReader>={}):AuthorizedInterventionReader=>({
  open:async()=>({scope,revision,sources:['orders']}),page:async()=>base,stillAuthorized:async()=>true,...overrides
});
test('exact scope and stable pages produce distinct aggregate, not raw evidence',async()=>{
  const r=await read(scope,reader({page:async({cursor})=>cursor===null?{...base,nextCursor:'2'}:{...base,cursor:'2',interventions:[{...base.interventions[0]!,eventId:'b'}]}}));
  assert.equal(r.coverage,'complete');assert.equal(r.observedOperations,1);assert.equal(r.observedInterventions,2);
  assert.equal(r.observedRepeatedOperations,1);assert.equal(r.interventionRateBps,10000);
  assert.equal('operations' in r,false);
});
test('foreign scope, revision, source and mismatched cursor fail closed',async()=>{
  for(const p of [{...base,scope:{...scope,scopeId:'foreign'}},{...base,revision:'changed'},
    {...base,source:'payments'},{...base,cursor:'wrong'},{...base,operations:[{...base.operations[0]!,source:'payments'}]}]){
    const r=await read(scope,reader({page:async()=>p}));assert.equal(r.coverage,'invalid');assert.equal(r.observedOperations,null);
  }
});
test('denied or revoked authority and provider errors hide all counts',async()=>{
  for(const a of [reader({open:async()=>null}),reader({stillAuthorized:async()=>false}),reader({page:async()=>{throw new Error('private');}})]){
    const r=await read(scope,a);assert.equal(r.coverage,'unavailable');assert.equal(r.observedOperations,null);
  }
});
test('coverage downgrade persists across pages; rate unavailable',async()=>{
  const r=await read(scope,reader({page:async({cursor})=>cursor===null?{...base,eventCoverage:'partial',nextCursor:'2'}:{...base,cursor:'2'}}));
  assert.equal(r.coverage,'partial');assert.equal(r.interventionRateBps,null);
});
test('cursor cycles and duplicate manifest sources rejected',async()=>{
  assert.equal((await read(scope,reader({page:async({cursor})=>({...base,cursor,nextCursor:'2'})}))).coverage,'invalid');
  assert.equal((await read(scope,reader({open:async()=>({scope,revision,sources:['orders','orders']})}))).coverage,'invalid');
});
test('page budget fails without reporting a truncated sample as complete',async()=>{
  let count=0;
  const r=await read(scope,reader({page:async({cursor})=>({...base,cursor,nextCursor:String(++count)})}));
  assert.equal(count,64);assert.equal(r.coverage,'unavailable');assert.equal(r.observedInterventions,null);
});
test('unavailable source cannot look like a zero-event report',async()=>{
  const r=await read(scope,reader({page:async()=>({...base,eventCoverage:'unavailable',interventions:[]})}));
  assert.equal(r.coverage,'unavailable');assert.equal(r.observedOperations,null);
});
