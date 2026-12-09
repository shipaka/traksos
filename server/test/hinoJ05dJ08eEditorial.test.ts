import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('J05D/J08E preserves 173 edition-scoped OEM identities',()=>{
 const name='hino-j08e-denso-gap-20261207.json',raw=read('../data/dtc-candidates/'+name),source=JSON.parse(raw),pack=inspectIntake(raw);
 assert.equal(pack.received,173);assert.equal(pack.uniqueIdentities,173);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/hino-j05d-j08e-cards.json')),prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,173);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,173);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const [i,c] of packet.cards.entries()){
  const r=source.records[i];assert.equal(c.code,r.code);assert.equal(c.variant,r.variant.toUpperCase());assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  if(r.scope_note==='DPF-equipped vehicles only'){assert.match(c.editorial.ru.scope,/Только комплектация с DPF/);assert.match(c.editorial.en.scope,/DPF-equipped vehicles only/);}
  for(const l of [c.editorial.ru,c.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);}
 }
 const find=(code:string,older:boolean)=>packet.cards.find((r:any)=>r.code===code&&r.variant.startsWith(older?'J05D':'J08E'));
 assert.match(find('P1215',false).editorial.en.meaning,/COM2\/COM1/);
 assert.match(find('P2103',true).editorial.en.meaning,/SCV/);
 assert.match(find('P0340',true).editorial.en.meaning,/inconsistent/);
 assert.match(find('P2635',false).editorial.en.meaning,/not a mandatory/);
 assert.match(find('P1427',true).titleEn,/Differential pressure/);assert.match(find('P1427',false).titleEn,/Exhaust pressure 1/);
 assert.match(read('../data/dtc-editorial/illustrations/hino-j05d-j08e.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
