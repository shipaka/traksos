import test from 'node:test';
import assert from 'node:assert/strict';
import { createCounterpartySourceCollection } from '../src/services/counterpartySourceCollection.ts';
import type { CounterpartyLocalSource } from '../src/services/counterpartySourceCollection.ts';
import type { TochkaCounterpartyReviewDeps } from '../src/services/tochkaCounterpartyReview.ts';
import { reviewCounterparty } from '../src/domain/counterpartyEvidence.ts';

const lookup={scopeId:'company-a',counterpartyId:'invoice-a',buyerInn:'7701234567'};
const now='2026-11-30T12:00:00.000Z';
const policy:TochkaCounterpartyReviewDeps['policy']={
  requiredFields:['inn','legalName','bankDetails'],
  sources:[
    {sourceId:'registry',fields:['inn','legalName'],maxAgeMs:1000},
    {sourceId:'bank',fields:['bankDetails'],maxAgeMs:1000},
  ],
};
const vals={inn:lookup.buyerInn,legalName:'Synthetic company',bankDetails:{bik:'123456789',account:'12345678901234567890'}};
const response=(patch:Record<string,unknown>={})=>({
  lookup,coverage:'complete',observations:[{evidenceId:'row-1',observedAt:now,values:vals}],...patch,
});
const reader=(sourceId:string,patch:Record<string,unknown>={}):CounterpartyLocalSource=>({
  sourceId,read:async()=>response(patch),
});
const signal=()=>new AbortController().signal;

test('all configured sources must report complete; values are limited to explicit field authority',async()=>{
  const read=createCounterpartySourceCollection(policy,[reader('registry'),reader('bank')],2);
  const result=await read(lookup,signal());
  assert.equal(result.coverage,'complete');
  assert.equal(result.observations[0].sourceId,'registry');
  assert.equal(result.observations[0].values.bankDetails,undefined);
  assert.equal(result.observations[1].values.inn,undefined);
  const review=reviewCounterparty({scopeId:lookup.scopeId,counterpartyId:lookup.counterpartyId,documentId:'a',values:vals},
    result.observations,{...policy,asOf:now},result.coverage);
  assert.equal(review.status,'matched_evidence');
});
test('unbound, failed or explicitly partial source prevents complete coverage',async()=>{
  const failure:CounterpartyLocalSource={sourceId:'bank',read:async()=>{throw new Error('private upstream detail');}};
  for(const readers of [[reader('registry')],[reader('registry'),failure],
      [reader('registry'),reader('bank',{coverage:'partial'})]]){
    const result=await createCounterpartySourceCollection(policy,readers,1)(lookup,signal());
    assert.equal(result.coverage,'partial');
    assert.equal(JSON.stringify(result).includes('private upstream detail'),false);
  }
  assert.equal((await createCounterpartySourceCollection(policy,[],1)(lookup,signal())).coverage,'unavailable');
});
test('lookup mismatch, injected identity, malformed values and duplicate observations are rejected',async()=>{
  for(const patch of [
    {lookup:{...lookup,scopeId:'another'}},
    {lookup:{...lookup,buyerInn:'7701234568'}},
    {observations:[{evidenceId:'row-1',observedAt:now,values:vals,sourceId:'forged'}]},
    {observations:[{evidenceId:'row-1',observedAt:now,values:{inn:1234567890}}]},
    {observations:Array.from({length:2},()=>({evidenceId:'row-1',observedAt:now,values:vals}))},
  ]){
    const result=await createCounterpartySourceCollection(policy,[reader('registry',patch)],1)(lookup,signal());
    assert.deepEqual(result,{coverage:'unavailable',observations:[]});
  }
});
test('different returned INN remains visible as a discrepancy for the same authenticated lookup',async()=>{
  const result=await createCounterpartySourceCollection(policy,[
    reader('registry',{observations:[{evidenceId:'row-1',observedAt:now,values:{...vals,inn:'7701234568'}}]}),
    reader('bank')],1)(lookup,signal());
  const review=reviewCounterparty({scopeId:lookup.scopeId,counterpartyId:lookup.counterpartyId,documentId:'a',values:vals},
    result.observations,{...policy,asOf:now},result.coverage);
  assert.equal(review.fields[0].status,'mismatch');
  assert.equal(review.status,'requires_review');
});
test('combined cap rejects excess evidence instead of hiding possible conflicts',async()=>{
  const observations=Array.from({length:60},(_,i)=>({evidenceId:String(i),observedAt:now,values:vals}));
  const read=createCounterpartySourceCollection(policy,[reader('registry',{observations}),reader('bank',{observations})],1);
  assert.deepEqual(await read(lookup,signal()),{coverage:'unavailable',observations:[]});
});
test('aborted non-cooperative read still occupies its slot until actual completion',async()=>{
  let finish:(value:unknown)=>void=()=>{};
  let calls=0;
  const slow:CounterpartyLocalSource={sourceId:'registry',read:async()=>{
    calls++;return new Promise(resolve=>{finish=resolve;});
  }};
  const read=createCounterpartySourceCollection({...policy,sources:[policy.sources[0]]},[slow],1);
  const controller=new AbortController();
  const first=read(lookup,controller.signal);
  controller.abort();
  assert.equal((await read(lookup,signal())).coverage,'unavailable');
  assert.equal(calls,1);
  finish(response());
  assert.equal((await first).coverage,'unavailable');
  const next=read(lookup,signal());
  assert.equal(calls,2);
  finish(response());
  assert.equal((await next).coverage,'complete');
});
test('invalid lookup or aborted caller never starts a source; unconfigured and duplicate sources are refused',async()=>{
  let calls=0;
  const source:CounterpartyLocalSource={sourceId:'registry',read:async()=>{calls++;return response();}};
  const read=createCounterpartySourceCollection(policy,[source],1);
  const controller=new AbortController();controller.abort();
  await read(lookup,controller.signal);
  await read({...lookup,buyerInn:'invalid'},signal());
  assert.equal(calls,0);
  assert.throws(()=>createCounterpartySourceCollection(policy,[reader('other')],1));
  assert.throws(()=>createCounterpartySourceCollection(policy,[source,source],1));
  assert.throws(()=>createCounterpartySourceCollection(policy,[source],0));
});
