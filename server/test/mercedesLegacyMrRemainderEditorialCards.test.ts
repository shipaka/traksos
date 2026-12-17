import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const read=(name:string)=>JSON.parse(readFileSync(new URL('../data/dtc-editorial/'+name,import.meta.url),'utf8'));
const packet=read('mercedes-legacy-mr-remainder-cards.json');
const prior=read('mercedes-legacy-mr-cards.json');
const source=readFileSync(new URL('../data/dtc-candidates/mercedes-wave27-legacy.json',import.meta.url),'utf8');
test('154 MR cards complete exactly the 239 archival MR identities without overlap',()=>{
 const pack=inspectIntake(source);
 const expected=pack.unique.filter(([,r])=>r.ecu==='MR');
 assert.equal(packet.schema,1);assert.equal(packet.cards.length,154);assert.equal(prior.cards.length,85);assert.equal(expected.length,239);
 const ids=new Set<string>();const diagrams=new Set<string>();const priorDiagrams=new Set<string>();
 for(const c of [...prior.cards,...packet.cards]){
  const key=JSON.stringify([c.protocol,c.make,c.ecu,c.variant,c.code]);
  assert.ok(!pack.conflictingIdentities.includes(key));
  const matches=expected.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===key);
  assert.equal(matches.length,1,key);
  const [id,r]=matches[0];assert.ok(!ids.has(id));ids.add(id);
  assert.equal(c.package,'mercedes-wave27-legacy.json');assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  assert.equal(c.variant,'MB_LEGACY_MR');assert.match(c.code,/^\d{4}$/);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.ok(l.scope.includes(c.variant));assert.ok(l.meaning);assert.ok(l.checks);assert.equal(l.wiring,null);assert.equal(l.measurements,null);assert.equal(l.location,null);
   if(l.illustrations && prior.cards.includes(c)){const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/mercedes-legacy-mr-[a-z-]+-diagnostic\.svg$/);priorDiagrams.add(name);continue;}
   if(l.illustrations){const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/mercedes-legacy-mr-(engine|scr|dpf|start)\.svg$/);assert.match(readFileSync(new URL('../data/dtc-editorial/'+name,import.meta.url),'utf8'),/^<svg /);diagrams.add(name);}
  }
 }
 assert.equal(ids.size,239);assert.equal(diagrams.size,4);assert.equal(priorDiagrams.size,9);
 const find=(code:string)=>packet.cards.find((c:any)=>c.code===code);
 assert.notEqual(find('3906').editorial.ru.checks,find('3907').editorial.ru.checks);
 assert.ok(find('4211').editorial.ru.meaning.includes('точки отбора'));
 assert.ok(find('4238').editorial.ru.checks.includes('не запускать принудительную регенерацию'));
 assert.ok(find('9961').editorial.ru.checks.includes('без обхода защиты'));
 assert.ok(!find('2122').titleRu.includes('X1.18/13'));
});
