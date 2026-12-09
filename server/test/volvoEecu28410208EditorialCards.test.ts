import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
const kotlin=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/Volvo2008EngineReference.kt');
const raw=read('../data/dtc-candidates/volvo-eecu-28410208.json');
const packet=JSON.parse(read('../data/dtc-editorial/volvo-eecu-28410208-cards.json'));
test('Volvo EECU archive extraction matches 66 groups and 183 exact distinct candidate codes',()=>{
 const source=kotlin.match(/private const val SOURCE="([^"]+)"/)?.[1];
 const expected=new Map<string,{description:string,locator:string}>();
 let groups=0;
 for(const m of kotlin.matchAll(/Group\("([^"]+)",(\d+),"([^"]+)",mapOf\((.*?)\),"([^"]*)","([^"]*)"\)/g)){
  groups++;
  for(const x of m[4].matchAll(/(\d+) to "([^"]+)"/g)){
   const code='MID128 '+m[1].replace(' ','')+' FMI'+x[1];
   assert.ok(!expected.has(code));
   expected.set(code,{description:m[3]+': '+x[2],locator:'Volvo 284-102-08 (5.08), p.'+m[2]+'; Volvo2008EngineReference.kt / MID 128 '+m[1]+' FMI '+x[1]});
  }
 }
 assert.equal(groups,66);assert.equal(expected.size,183);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,183);assert.equal(pack.uniqueIdentities,183);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 assert.equal(packet.schema,1);assert.equal(packet.cards.length,183);
 const ids=new Set<string>();const diagrams=new Set<string>();
 for(const c of packet.cards){
  const key=JSON.stringify([c.protocol,c.make,c.ecu,c.variant,c.code]);
  const matches=pack.unique.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===key);
  assert.equal(matches.length,1,key);
  const [id,r]=matches[0];assert.ok(!ids.has(id));ids.add(id);
  assert.equal(r.evidence,'candidate');assert.equal(r.protocol,'J1587');assert.equal(r.source,source);
  assert.equal(r.description,expected.get(r.code)?.description);assert.equal(r.locator,expected.get(r.code)?.locator);
  assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.ok(l.scope.includes('284-102-08'));assert.ok(l.checks);assert.ok(l.meaning);assert.equal(l.wiring,null);assert.equal(l.measurements,null);assert.equal(l.location,null);
   const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/volvo-eecu-28410208-(engine|scr|network)\.svg$/);assert.match(read('../data/dtc-editorial/'+name),/^<svg /);diagrams.add(name);
  }
 }
 assert.equal(ids.size,183);assert.equal(diagrams.size,3);
 const find=(code:string)=>packet.cards.find((c:any)=>c.code===code);
 assert.ok(find('MID128 PID94 FMI1'));assert.equal(find('94:1'),undefined);
 assert.ok(find('MID128 PPID273 FMI1'));assert.ok(find('MID128 PSID273 FMI1')===undefined);
 assert.notEqual(find('MID128 SID231 FMI2').titleRu,find('MID128 PSID232 FMI2').titleRu);
 assert.ok(find('MID128 PID100 FMI1').editorial.ru.checks.includes('остановить двигатель'));
 assert.equal(find('MID128 PID102 FMI0'),undefined);
});
