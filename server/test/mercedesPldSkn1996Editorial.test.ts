import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Mercedes PLD/SKN 1996: 115 source identities with exact code spacing and unpublished drafts',()=>{
 const name='mercedes-wave30-pld.json',raw=read('../data/dtc-candidates/'+name);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,115);assert.equal(pack.uniqueIdentities,115);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/mercedes-pld-skn-1996-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,115);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,115);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('0 97 44').editorial.ru.checks,/Цилиндр 8.*подтвердить число цилиндров/);
 assert.match(find('2 57 28').editorial.en.checks,/does not specify short direction/);
 assert.match(find('1 03 13').editorial.ru.checks,/не переставлять контакты/);
 assert.match(find('1 01 00').editorial.ru.checks,/CAN-H/);
 assert.match(find('1 01 01').editorial.ru.checks,/CAN-L/);
 assert.match(find('1 99 61').editorial.ru.checks,/не обходить иммобилайзер/);
 assert.notEqual(find('0 40 37').code,find('0 40 48').code);
 for(const c of packet.cards){
  assert.equal(c.protocol,'OEM');assert.equal(c.ecu,'PLD');assert.equal(c.variant,'MB_PLD_SKN_1996');
  assert.match(c.code,/^[012] \d{2} \d{2}$/);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);
   assert.ok(l.illustrations.startsWith('illustrations/mercedes-pld-skn-1996.svg'));
  }
 }
 assert.match(read('../data/dtc-editorial/illustrations/mercedes-pld-skn-1996.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
