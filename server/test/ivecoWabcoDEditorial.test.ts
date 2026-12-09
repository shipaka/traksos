import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Iveco WABCO D: 95 source identities, distinct wheel assignments and no publication',()=>{
 const name='iveco-wabco-d-la-r6.json',raw=read('../data/dtc-candidates/'+name);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,95);assert.equal(pack.uniqueIdentities,95);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/iveco-wabco-d-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,95);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,95);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 for(const [hex,wheel] of [['40B01','переднее левое'],['40B02','переднее правое'],['40B03','заднее левое'],['40B04','заднее правое']]){
  for(let f=1;f<=12;f++){const c=find('HEX '+hex+' FMI '+String(f).padStart(2,'0'));assert.ok(c);assert.ok(c.editorial.ru.checks.includes(wheel));}
 }
 assert.match(find('HEX 40B07 FMI 06').editorial.ru.checks,/не согласованы/);
 assert.match(find('HEX 40BE7 FMI 09').editorial.ru.checks,/ETC\/EEC1/);
 assert.match(find('HEX 40BFE FMI 08').editorial.ru.checks,/стенд/);
 assert.match(find('HEX 40BFD FMI 12').editorial.en.checks,/do not erase EEPROM/);
 for(const c of packet.cards){
  assert.equal(c.protocol,'OEM');assert.equal(c.ecu,'ABS WABCO D');
  assert.match(c.editorial.ru.checks,/не проводить активные тесты/);
  assert.match(c.editorial.en.checks,/no active tests/);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);
   assert.ok(l.illustrations.startsWith('illustrations/iveco-wabco-d.svg'));
  }
 }
 assert.match(read('../data/dtc-editorial/illustrations/iveco-wabco-d.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
