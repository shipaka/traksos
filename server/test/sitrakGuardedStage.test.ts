import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db,Queryable } from '../src/db/index.ts';
import type { IntakeRow } from '../src/domain/sharedDtcIntake.ts';
import { preflightSitrakEdition,type PreparedPackage,type ExistingStaging } from '../src/domain/sitrakCombinedPreflight.ts';
import { readSitrakDtcInventory } from '../src/services/sitrakDtcInventorySnapshot.ts';
import { guardedStageSitrak,assertReviewedBinding } from '../src/services/sitrakGuardedStage.ts';

const row=(n:number):IntakeRow=>({protocol:'J1939',make:'SITRAK',ecu:'BOSCH',variant:'UNSPECIFIED',
  code:n+':3',description:'RU: Fixture '+n,source:'https://github.com/STAS63-bit/sitrak-error-codes/blob/fdb0c0d9daf0643975b0ff62e0ff69ef9c07f742/error-codes.json',
  locator:'Row '+n+'; fixture',evidence:'candidate'});
const baseline=Array.from({length:3283},(_,i)=>row(i+1));
const additional=Array.from({length:2165},(_,i)=>row(i+3284));
const expected={baseline,additional};
const packages:PreparedPackage[]=[];
for(const lane of ['baseline','additional'] as const)for(let i=0;i<expected[lane].length;i+=1000){
 packages.push({lane,raw:JSON.stringify({schema:1,origin:'SITRAK / МегаДата CC BY 4.0',records:expected[lane].slice(i,i+1000),aliases:[]})});
}
function fixture(failInsert=false){
 let staged:ExistingStaging[]=[];let locks=0,inserts=0;
 const calls:string[]=[];
 const q:Queryable={one:async()=>{throw Error('Unexpected one');},
 query:async<T>(sql:string,params?:unknown[]):Promise<T[]>=>{
  calls.push(sql);
  if(sql.startsWith('lock table')){locks++;return [];}
  if(sql.startsWith('set '))return [];
  if(sql.startsWith('select id,protocol'))return structuredClone(staged) as unknown as T[];
  if(sql.startsWith('select protocol,make,ecu,code from diagnostic_codes'))return [];
  if(sql.includes('having count(distinct description)'))return [];
  if(sql.startsWith('insert into diagnostic_code_candidates')){
   if(!locks)throw Error('No lock');
   if(failInsert&&inserts++===1)throw Error('Synthetic insert failure');
   const p=params as string[],added:ExistingStaging[]=[];
   for(let i=0;i<p.length;i+=12)added.push({id:p[i],protocol:p[i+1],make:p[i+2],ecu:p[i+3],variant:p[i+4],code:p[i+5],description:p[i+6],review_state:'pending'});
   staged.push(...added);return added.map(x=>({id:x.id})) as unknown as T[];
  }
  throw Error('Unexpected query');
 }};
 const db:Db={driver:'pg',query:async()=>{throw Error('Outside tx');},one:async()=>{throw Error('Outside tx');},
  close:async()=>{},exec:async()=>{throw Error('Unexpected exec');},
  tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{const before=structuredClone(staged);try{return await fn(q);}catch(e){staged=before;throw e;}}};
 return {db,calls,get staged(){return staged;},get locks(){return locks;}};
}
async function binding(db:Db){
 const report=preflightSitrakEdition(packages,expected,await readSitrakDtcInventory(db));
 return {packageSetSha256:report.packageSetSha256,expectedDigest:report.expectedDigest,inventoryRevision:report.inventoryRevision!};
}
test('candidate edition stages atomically under both locks and does not publish',async()=>{
 const f=fixture(),b=await binding(f.db);
 const result=await guardedStageSitrak(f.db,packages,expected,b);
 assert.equal(result.inserted,5448);assert.equal(result.published,false);assert.equal(f.staged.length,5448);
 assert.ok(f.staged.every(x=>x.review_state==='pending'));assert.equal(f.locks,1);
});
test('stale package binding is rejected before acquiring locks',async()=>{
 const f=fixture(),b=await binding(f.db);
 await assert.rejects(guardedStageSitrak(f.db,packages,expected,{...b,packageSetSha256:'0'.repeat(64)}),/package set changed/);
 assert.equal(f.locks,0);assert.equal(f.staged.length,0);
});
test('stale snapshot is rejected while locks are held',async()=>{
 const f=fixture(),b=await binding(f.db);
 await assert.rejects(guardedStageSitrak(f.db,packages,expected,{...b,inventoryRevision:'sitrak-inventory-v1:'+'0'.repeat(64)}),/binding changed/);
 assert.equal(f.locks,1);assert.equal(f.staged.length,0);
});
test('mid-batch failure rolls back in transaction fixture',async()=>{
 const f=fixture(true),b=await binding(f.db);
 await assert.rejects(guardedStageSitrak(f.db,packages,expected,b),/Synthetic insert failure/);
 assert.equal(f.staged.length,0);
});
test('any overlap blocks stage even with matching reviewed digest',async()=>{
 const f=fixture(),b=await binding(f.db);
 const report=preflightSitrakEdition(packages,expected,await readSitrakDtcInventory(f.db));
 assert.throws(()=>assertReviewedBinding({...report,overlapRows:1},b),/overlaps/);
});
