import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Stralis MS6.2 editorial covers 43 exact candidate identities, not published',()=>{
 const name='iveco-stralis-2008-ms62-r2.json',raw=read('../data/dtc-candidates/'+name);
 const source=JSON.parse(raw).records,pack=inspectIntake(raw);
 assert.equal(pack.received,43);assert.equal(pack.uniqueIdentities,43);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/iveco-stralis-ms62-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,43);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,43);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 assert.deepEqual(packet.cards.map((r:any)=>r.code),source.map((r:any)=>r.code));
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('0B').editorial.ru.scope,/0B \/ блинк-код 1-1/);
 assert.match(find('4A').editorial.ru.checks,/не отправлять/);
 assert.match(find('2B').editorial.en.checks,/do not reproduce/);
 assert.match(find('33').editorial.ru.checks,/цилиндра 1/);
 assert.match(find('38').editorial.ru.checks,/цилиндра 6/);
 assert.notEqual(find('4C').code,find('4D').code);
 for(const card of packet.cards){
  assert.equal(card.protocol,'OEM');assert.equal(card.ecu,'EDC MS6.2');
  for(const l of [card.editorial.ru,card.editorial.en]){
   assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);
   assert.ok(l.illustrations.startsWith('illustrations/iveco-stralis-ms62.svg'));
  }
 }
 assert.match(read('../data/dtc-editorial/illustrations/iveco-stralis-ms62.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
