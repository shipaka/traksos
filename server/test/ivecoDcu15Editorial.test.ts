import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Iveco DCU15: exact 234 identities, separate versions and unpublished drafts',()=>{
 const name='iveco-dcu15-v74-la-r5.json',raw=read('../data/dtc-candidates/'+name);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,234);assert.equal(pack.uniqueIdentities,234);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/iveco-dcu15-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,234);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,234);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 assert.equal(packet.cards.filter((r:any)=>r.variant.endsWith('/ V74')).length,114);
 assert.equal(packet.cards.filter((r:any)=>r.variant.endsWith('/ ВЕРСИЯ В СТРОКЕ НЕ УКАЗАНА')).length,120);
 const first=packet.cards.find((r:any)=>r.code==='HEX 003D13 FMI 03');
 assert.match(first.editorial.ru.scope,/Строка V74/);
 const alt=packet.cards.find((r:any)=>r.expectedDescription.includes('CAN либо')&&r.expectedDescription.includes('прямого датчика'));
 assert.ok(alt);assert.match(alt.editorial.ru.checks,/альтернативы CAN и прямого входа/);
 const group=packet.cards.find((r:any)=>r.expectedDescription.includes('Групповая ошибка'));
 assert.match(group.editorial.ru.checks,/первичные коды/);
 const memory=packet.cards.find((r:any)=>r.expectedDescription.includes('Ошибка записи EEPROM'));
 assert.match(memory.editorial.en.checks,/do not erase EEPROM/);
 for(const c of packet.cards){
  assert.equal(c.protocol,'OEM');assert.equal(c.ecu,'UDS DCU15');
  assert.match(c.editorial.ru.checks,/Не запускать активное дозирование/);
  if(!c.variant.endsWith('/ V74'))assert.match(c.editorial.ru.scope,/не считать V74/);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);
   assert.ok(l.illustrations.startsWith('illustrations/iveco-dcu15.svg'));
  }
 }
 assert.match(read('../data/dtc-editorial/illustrations/iveco-dcu15.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
