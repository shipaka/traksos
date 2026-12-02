import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import type { Db, Queryable } from '../src/db/index.ts';
import { createCounterpartyReviewComposition, type ScopedCounterpartyBinding, type CounterpartyReviewCompositionConfig } from '../src/services/counterpartyReviewComposition.ts';
import { readPgCounterpartyInvoiceGrant } from '../src/services/counterpartyInvoiceGrantStore.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now='2026-12-01T10:00:00.000Z';
const exporter=generateKeyPairSync('ed25519'),authority=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const lookup={scopeId:id(1),counterpartyId:'tochka-invoice:'+id(5),buyerInn:'1234567890'};
const signal=()=>new AbortController().signal;
function signed(value:unknown,key=exporter.privateKey){
  const payload=Buffer.from(JSON.stringify(value));return {payload,signature:sign(null,payload,key)};
}
function binding(scopeId=id(1), onRead=()=>{}):ScopedCounterpartyBinding{
  return {scopeId,sourceId:'registry',keyId:'source-1',publicKey:exporter.publicKey,maxPackageAgeMs:60_000,
    readPackage:async l=>{
      onRead();return signed({format:'traksos-counterparty-evidence-v2',sourceId:'registry',keyId:'source-1',
        lookup:l,revision:1,generatedAt:now,coverage:'complete',
        observations:[{evidenceId:'e1',observedAt:now,values:{inn:l.buyerInn,legalName:'Synthetic'}}]});
    },
    authority:{authorityId:'authority',publicKey:authority.publicKey,maxAgeMs:1000,readAssertion:async c=>signed({
      format:'traksos-counterparty-current-v1',authorityId:'authority',nonce:c.nonce,candidate:c.candidate,
      status:'current',issuedAt:now,expiresAt:'2026-12-01T10:00:01.000Z'},authority.privateKey)},
  };
}
function config(bindings:ScopedCounterpartyBinding[]=[binding()]):CounterpartyReviewCompositionConfig{
  return {enabled:true,now:()=>new Date(now),policy:{requiredFields:['inn'],
    sources:[{sourceId:'registry',fields:['inn'],maxAgeMs:60_000}]},bindings,readTimeoutMs:1000,maxConcurrentReads:1};
}
function db(onWrite=()=>{}):Db{
  const q={one:async(_sql:string,p:unknown[])=>{onWrite();return {revision:p[1],digest:p[3]};}} as Queryable;
  return {driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
}
test('disabled by default and non-PG explicit activation is denied',()=>{
  const mini={driver:'mini'} as Db;
  assert.equal(createCounterpartyReviewComposition(mini),undefined);
  assert.equal(createCounterpartyReviewComposition(mini,{enabled:false}),undefined);
  assert.throws(()=>createCounterpartyReviewComposition(mini,config()),/PostgreSQL/);
});
test('exact scope chooses only pinned reader and PG fence; unknown scope performs no retrieval',async()=>{
  let first=0,second=0,writes=0;
  const deps=createCounterpartyReviewComposition(db(()=>writes++),config([binding(id(1),()=>first++),binding(id(2),()=>second++)]))!;
  assert.equal(deps.readGrant,readPgCounterpartyInvoiceGrant);
  assert.equal((await deps.readEvidence({...lookup,scopeId:id(3)},signal())).coverage,'unavailable');
  assert.deepEqual([first,second,writes],[0,0,0]);
  const result=await deps.readEvidence({...lookup,scopeId:id(2)},signal());
  assert.equal(result.coverage,'complete');
  assert.equal(result.observations[0]?.values.inn,lookup.buyerInn);
  assert.equal(result.observations[0]?.values.legalName,undefined);
  assert.deepEqual([first,second,writes],[0,1,1]);
});
test('missing configured source means partial coverage, never inferred complete',async()=>{
  const c=config();
  c.policy={...c.policy,sources:[...c.policy.sources,{sourceId:'bank',fields:['inn'],maxAgeMs:1000}]};
  const result=await createCounterpartyReviewComposition(db(),c)!.readEvidence(lookup,signal());
  assert.equal(result.coverage,'partial');
});
test('reject duplicate scope/source, unknown scope format and cross-role key reuse',()=>{
  assert.throws(()=>createCounterpartyReviewComposition(db(),config([binding(),binding()])),/Duplicate/);
  assert.throws(()=>createCounterpartyReviewComposition(db(),config([binding('bad')])),/scope/);
  const a=binding(),b=binding(id(2));b.authority={...b.authority,publicKey:exporter.publicKey};
  assert.throws(()=>createCounterpartyReviewComposition(db(),config([a,b])),/separate/);
  const c=binding(id(2));c.publicKey=other.publicKey;c.authority={...c.authority,publicKey:exporter.publicKey};
  assert.throws(()=>createCounterpartyReviewComposition(db(),config([a,c])),/separate/);
});
test('invalid field authority, limits and unknown sources rejected before reads',()=>{
  let reads=0;
  const c=config([binding(id(1),()=>reads++)]);
  assert.throws(()=>createCounterpartyReviewComposition(db(),{...c,maxConcurrentReads:0}),/Invalid/);
  assert.throws(()=>createCounterpartyReviewComposition(db(),{...c,policy:{...c.policy,requiredFields:['inn','bankDetails']}}),/authority/);
  assert.throws(()=>createCounterpartyReviewComposition(db(),{...c,bindings:[{...c.bindings[0]!,sourceId:'other'}]}),/Unconfigured/);
  assert.equal(reads,0);
});
test('shared concurrency slot spans scopes and remains occupied during aborted pending read',async()=>{
  let release!:()=>void,started!:()=>void;
  const wait=new Promise<void>(r=>release=r),entered=new Promise<void>(r=>started=r);
  const a=binding(),original=a.readPackage;
  a.readPackage=async(l,s)=>{started();await wait;return original(l,s);};
  let reads=0;
  const deps=createCounterpartyReviewComposition(db(),config([a,binding(id(2),()=>reads++)]))!;
  const ac=new AbortController(),pending=deps.readEvidence(lookup,ac.signal);
  await entered;ac.abort();
  assert.equal((await deps.readEvidence({...lookup,scopeId:id(2)},signal())).coverage,'unavailable');
  assert.equal(reads,0);release();
  assert.equal((await pending).coverage,'unavailable');
  assert.equal((await deps.readEvidence({...lookup,scopeId:id(2)},signal())).coverage,'complete');
  assert.equal(reads,1);
});
test('policy and binding copy cannot be expanded by mutating input after construction',async()=>{
  const b=binding();const c=config([b]);
  const deps=createCounterpartyReviewComposition(db(),c)!;
  b.scopeId=id(3);c.policy={requiredFields:['inn','legalName'],sources:[{sourceId:'registry',fields:['inn','legalName'],maxAgeMs:1000}]};
  assert.ok(Object.isFrozen(deps.policy));assert.ok(Object.isFrozen(deps.policy.sources[0]?.fields));
  assert.equal((await deps.readEvidence({...lookup,scopeId:id(3)},signal())).coverage,'unavailable');
  assert.equal((await deps.readEvidence(lookup,signal())).observations[0]?.values.legalName,undefined);
});
