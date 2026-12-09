import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Iveco EDC7UC31: 288 exact source identities and safe editorial drafts',()=>{
 const name='iveco-edc7uc31-la-r4.json',raw=read('../data/dtc-candidates/'+name);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,288);assert.equal(pack.uniqueIdentities,288);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/iveco-edc7uc31-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,288);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,288);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('HEX 20028 FMI 04').expectedDescription,/Главное реле 1/);
 assert.match(find('HEX 20092 FMI 04').expectedDescription,/Привод наддува/);
 assert.match(find('HEX 10061 FMI 04').editorial.ru.checks,/не определён однозначно/);
 assert.match(find('HEX 10066 FMI 12').editorial.en.checks,/Unclassified/);
 assert.match(find('HEX 10061 FMI 02').editorial.en.checks,/High-side switch shorted to ground/);
 assert.match(find('HEX 100C6 FMI 03').editorial.ru.checks,/не отправлять управляющие сообщения/);
 assert.match(find('HEX 20038 FMI 12').editorial.ru.checks,/остановить двигатель/);
 assert.match(find('HEX 100E2 FMI 04').editorial.ru.checks,/не обходить иммобилайзер/);
 for(const c of packet.cards){
  assert.equal(c.protocol,'OEM');assert.equal(c.ecu,'EDC7UC31');
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);
   assert.ok(l.illustrations.startsWith('illustrations/iveco-edc7uc31.svg'));
  }
 }
 assert.match(read('../data/dtc-editorial/illustrations/iveco-edc7uc31.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
