import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareEditorialPacket, editorialDetails } from '../src/domain/sharedDtcEditorial.ts';
import { reviewCandidate } from '../src/domain/sharedDtcReview.ts';
import type { Db,Queryable } from '../src/db/index.ts';
const packet=JSON.parse(readFileSync(new URL('../data/dtc-editorial/allison-3000-4000-cards.json',import.meta.url),'utf8'));
const packages=new Map<string,string>(['allison-3000-4000-gen4.json','allison-3000-4000-gen5-6.json'].map(name=>[name,readFileSync(new URL('../data/dtc-candidates/'+name,import.meta.url),'utf8')]));
test('16 real existing source rows become exact editable canonical review inputs',()=>{
  const results=prepareEditorialPacket(packet,packages);
  assert.equal(results.length,16);
  assert.equal(new Set(results.map(r=>r.candidateId)).size,16);
  assert.equal(new Set(results.map(r=>r.canonicalId)).size,16);
  assert.equal(results.filter(r=>r.reviewDraft.editorial.ru.measurements!==null).length,4);
  for(const r of results){
    assert.equal(r.publicationReady,false);
    assert.equal(r.publicationAudience,'master');
    assert.equal(r.rightsConfirmationRequired,true);
    assert.equal(r.reviewDraft.editorial.sourceLocator,r.sourceLocator);
  }
  const same=results.filter(r=>JSON.parse(r.canonicalId)[3]==='P0711');
  assert.equal(same.length,2);
  assert.notEqual(same[0].canonicalId,same[1].canonicalId);
  assert.ok(same.some(r=>r.reviewDraft.editorial.ru.measurements===null));
  assert.ok(same.some(r=>r.reviewDraft.editorial.ru.measurements?.includes('3511')));
});
test('source changes, duplicates and missing sections fail closed',()=>{
  const x=structuredClone(packet);x.cards[0].expectedDescription+=' changed';
  assert.throws(()=>prepareEditorialPacket(x,packages),/Source row changed/);
  const y=structuredClone(packet);y.cards.push(y.cards[0]);
  assert.throws(()=>prepareEditorialPacket(y,packages),/Duplicate/);
  const z=structuredClone(packet);z.cards[0].editorial.ru.checks=null;
  assert.throws(()=>prepareEditorialPacket(z,packages),/Required editorial section/);
});
test('explicit review writes both languages to the existing canonical record with master-only flag, not publication',async()=>{
  const item=prepareEditorialPacket(packet,packages)[0];
  const r=packet.cards[0];
  const c={id:item.candidateId,protocol:r.protocol,make:r.make,ecu:r.ecu,variant:r.variant,code:r.code,description:r.expectedDescription,source_url:r.sourceUrl,source_locator:r.editorial.sourceLocator,review_state:'pending'};
  const writes:{sql:string;params:unknown[]}[]=[];
  const q={one:async(sql:string)=>sql.includes('for update')?c:null,query:async(sql:string,params:unknown[]=[])=>{
    writes.push({sql,params});return sql.includes('returning code')?[{code:c.code}]:[];
  }} as unknown as Queryable;
  const db={tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const input={...item.reviewDraft,reviewer:'test operator',reason:'synthetic approval only',sourceLicense:'test rights only'};
  assert.equal((await reviewCandidate(db,input)).published,false);
  const insert=writes.find(w=>w.sql.includes('insert into diagnostic_codes'))!;
  assert.ok(insert.sql.includes('editorial_master_only'));
  assert.ok(insert.params.includes(true));
  const rendered=editorialDetails(item.reviewDraft.editorial);
  assert.ok(insert.params.includes(rendered.detailRu));
  assert.ok(insert.params.includes(rendered.detailEn));
  assert.ok(rendered.detailRu.includes(item.sourceLocator));
  assert.ok(writes.every(w=>!w.sql.includes('diagnostic_code_publication')));
  writes.length=0;
  await assert.rejects(reviewCandidate(db,{...input,editorial:{...input.editorial,sourceLocator:'wrong'}}),/locator mismatch/);
  assert.equal(writes.length,0);
});
