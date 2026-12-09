import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const packet=JSON.parse(readFileSync(new URL('../data/dtc-editorial/mercedes-legacy-fr-cards.json',import.meta.url),'utf8'));
const source=readFileSync(new URL('../data/dtc-candidates/mercedes-wave27-legacy.json',import.meta.url),'utf8');
test('78 FR cards preserve all exact source identities and distinguish faults',()=>{
 const pack=inspectIntake(source);
 const expected=pack.unique.filter(([,r])=>r.ecu==='FR');
 assert.equal(packet.schema,1);assert.equal(packet.cards.length,78);assert.equal(expected.length,78);
 const ids=new Set<string>();const diagrams=new Set<string>();
 for(const c of packet.cards){
  const key=JSON.stringify([c.protocol,c.make,c.ecu,c.variant,c.code]);
  assert.ok(!pack.conflictingIdentities.includes(key));
  const matches=expected.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===key);
  assert.equal(matches.length,1,key);
  const [id,r]=matches[0];assert.ok(!ids.has(id));ids.add(id);
  assert.equal(c.package,'mercedes-wave27-legacy.json');assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  assert.equal(c.variant,'MB_LEGACY_FR');assert.match(c.code,/^\d{4}$/);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.ok(l.scope.includes(c.variant));assert.ok(l.meaning);assert.ok(l.checks);assert.equal(l.wiring,null);assert.equal(l.measurements,null);assert.equal(l.location,null);
   if(l.illustrations){const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/mercedes-legacy-fr-(network|inputs|outputs)\.svg$/);assert.match(readFileSync(new URL('../data/dtc-editorial/'+name,import.meta.url),'utf8'),/^<svg /);diagrams.add(name);}
  }
 }
 assert.equal(ids.size,78);assert.equal(diagrams.size,3);
 const find=(code:string)=>packet.cards.find((c:any)=>c.code===code);
 assert.equal(find('110'),undefined);assert.ok(find('0110'));
 assert.notEqual(find('5052').editorial.ru.checks,find('5053').editorial.ru.checks);
 assert.ok(find('5052').editorial.ru.meaning.includes('не подтверждённая распиновка'));
 assert.ok(!find('5052').titleRu.includes('X3.15/4'));
 assert.notEqual(find('4440').titleEn,find('4540').titleEn);
 assert.ok(find('7070').editorial.ru.checks.includes('OEM-процедуре'));
});
