import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Mercedes PSM wave 30: 261 scoped identities, no overlap with archived PSM/BS cards',()=>{
 const name='mercedes-wave30-psm.json',raw=read('../data/dtc-candidates/'+name);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,261);assert.equal(pack.uniqueIdentities,261);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/mercedes-psm-wave30-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,261);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,261);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 assert.equal(packet.cards.filter((r:any)=>r.variant==='MB_LEGACY_PSM').length,117);
 assert.equal(packet.cards.filter((r:any)=>r.variant==='MB_WIS_PSM_BM963_964').length,144);
 const key=(r:any)=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code]);
 const previous=new Set(JSON.parse(read('../data/dtc-editorial/mercedes-legacy-psm-bs-cards.json')).cards.map(key));
 assert.ok(packet.cards.every((r:any)=>!previous.has(key(r))));
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('2420').editorial.ru.checks,/не подтверждено как физическая распиновка/);
 assert.match(find('3020').editorial.ru.checks,/Сохранить варианты назначения/);
 assert.match(find('2722').editorial.ru.checks,/отсутствие обратной связи/);
 assert.match(find('2723').editorial.ru.checks,/отсутствие команды/);
 assert.match(find('00F2E4').editorial.en.meaning,/not confirmed physical pinout/);
 assert.match(find('5080').editorial.ru.checks,/Не повторять отключение/);
 for(const c of packet.cards){
  assert.equal(c.protocol,'OEM');assert.equal(c.ecu,'PSM');
  assert.match(c.editorial.ru.checks,/Не обходить защиту/);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);
   assert.ok(l.illustrations.startsWith('illustrations/mercedes-psm-wave30.svg'));
  }
 }
 assert.match(read('../data/dtc-editorial/illustrations/mercedes-psm-wave30.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
