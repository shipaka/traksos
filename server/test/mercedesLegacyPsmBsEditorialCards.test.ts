import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const packet=JSON.parse(readFileSync(new URL('../data/dtc-editorial/mercedes-legacy-psm-bs-cards.json',import.meta.url),'utf8'));
const source=readFileSync(new URL('../data/dtc-candidates/mercedes-wave27-legacy.json',import.meta.url),'utf8');
test('all 151 PSM and BS cards retain exact source and distinct ECU identities',()=>{
 const pack=inspectIntake(source);
 const expected=pack.unique.filter(([,r])=>['PSM','BS'].includes(r.ecu));
 assert.equal(packet.schema,1);assert.equal(packet.cards.length,151);assert.equal(expected.length,151);
 const ids=new Set<string>(); const diagrams=new Set<string>();
 for(const c of packet.cards){
  const key=JSON.stringify([c.protocol,c.make,c.ecu,c.variant,c.code]);
  assert.ok(!pack.conflictingIdentities.includes(key));
  const matches=expected.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===key);
  assert.equal(matches.length,1,key);
  const [id,r]=matches[0];assert.ok(!ids.has(id));ids.add(id);
  assert.equal(c.package,'mercedes-wave27-legacy.json');assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  assert.match(c.code,/^\d{4}$/);assert.equal(c.variant,'MB_LEGACY_'+c.ecu);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.ok(l.scope.includes(c.variant));assert.ok(l.meaning);assert.ok(l.checks);
   assert.equal(l.wiring,null);assert.equal(l.measurements,null);assert.equal(l.location,null);
   if(l.illustrations){const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/mercedes-legacy-(psm-can|bs-wheel|bs-brake)\.svg$/);assert.match(readFileSync(new URL('../data/dtc-editorial/'+name,import.meta.url),'utf8'),/^<svg /);diagrams.add(name);}
  }
 }
 assert.equal(ids.size,151);assert.equal(diagrams.size,3);
 const find=(ecu:string,code:string)=>packet.cards.find((c:any)=>c.ecu===ecu&&c.code===code);
 assert.equal(packet.cards.filter((c:any)=>c.ecu==='PSM').length,27);
 assert.equal(packet.cards.filter((c:any)=>c.ecu==='BS').length,124);
 assert.notEqual(find('PSM','0162').titleRu,find('BS','0162').titleRu);
 assert.equal(find('BS','162'),undefined);
 assert.ok(find('BS','2291').editorial.ru.meaning.includes('не установлен'));
 assert.ok(find('BS','9002').editorial.ru.meaning.includes('не является подтверждённой распиновкой'));
 assert.notEqual(find('BS','4040').editorial.ru.checks,find('BS','4042').editorial.ru.checks);
});
