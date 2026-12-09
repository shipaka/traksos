import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalCandidateKey,reviewCandidate } from '../src/domain/sharedDtcReview.ts';
import type { Db,Queryable } from '../src/db/index.ts';
const c={id:'a'.repeat(64),protocol:'OEM',make:'TEST',ecu:'ABS',variant:'A',code:'001',description:'Synthetic',source_url:'https://example.invalid',source_locator:'synthetic test row',review_state:'pending'};
const input={candidateId:c.id,reviewer:'test',reason:'synthetic review',decision:'accepted' as const,titleEn:'Test',titleRu:'Тест',sourceLicense:'test'};
function fixture(collision=false){
  const writes:string[]=[];
  const q={one:async(sql:string)=>sql.includes('for update')?c:sql.includes('from diagnostic_codes')&&collision?{code:'001'}:null,query:async(sql:string)=>{writes.push(sql);return sql.includes('returning code')?[{code:'001'}]:[];}} as unknown as Queryable;
  const db={tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {db,writes};
}
test('distinct ECU variants retain distinct keys',()=>assert.notDeepEqual(canonicalCandidateKey(c),canonicalCandidateKey({...c,variant:'B'})));
test('acceptance adds only unverified canonical record and audit',async()=>{
  const {db,writes}=fixture();
  assert.equal((await reviewCandidate(db,input)).published,false);
  assert.ok(writes.some(s=>s.includes("'unverified'")));
  assert.ok(writes.some(s=>s.includes('diagnostic_code_review_log')));
  assert.ok(writes.every(s=>!s.includes('diagnostic_code_publication')));
});
test('existing canonical collision stops before writes',async()=>{
  const {db,writes}=fixture(true);
  await assert.rejects(reviewCandidate(db,input),/Canonical collision/);
  assert.equal(writes.length,0);
});
test('rejection does not add canonical record',async()=>{
  const {db,writes}=fixture();
  await reviewCandidate(db,{...input,decision:'rejected'});
  assert.ok(writes.every(s=>!s.includes('insert into diagnostic_codes')));
});
