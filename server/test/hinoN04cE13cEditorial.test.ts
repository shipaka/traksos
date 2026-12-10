import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('N04C-TF/E13C preserve 193 scoped source codes and exclude held records',()=>{
 const name='hino-n04c-e13c-20261207.json',raw=read('../data/dtc-candidates/'+name),source=JSON.parse(raw),pack=inspectIntake(raw);
 assert.equal(pack.received,193);assert.equal(pack.uniqueIdentities,193);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/hino-n04c-e13c-cards.json')),prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,193);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,193);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const [i,c] of packet.cards.entries()){
  const r=source.records[i];assert.equal(c.code,r.code);assert.equal(c.variant,r.variant.toUpperCase());assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  for(const l of [c.editorial.ru,c.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);}
 }
 for(const code of ['P0097','P0098']){
  const a=packet.cards.find((r:any)=>r.code===code&&r.variant.startsWith('N04C')),b=packet.cards.find((r:any)=>r.code===code&&r.variant.startsWith('E13C'));
  assert.match(a.titleEn,/Post-turbo/);assert.match(b.titleEn,/EGR temperature/);assert.notEqual(a.variant,b.variant);
 }
 for(const h of source.review_hold)assert.ok(!packet.cards.some((c:any)=>c.code===h.code&&c.variant===h.variant.toUpperCase()));
 assert.match(read('../data/dtc-editorial/illustrations/hino-n04c-e13c.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
