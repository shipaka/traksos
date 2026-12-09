import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
const kotlin=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoMid136Reference.kt');
const packet=JSON.parse(read('../data/dtc-editorial/volvo-mid136-acu-cards.json'));
test('MID136 extraction preserves 382 scoped archive identities without ABS/EBS collision',()=>{
 const source=kotlin.match(/private const val SOURCE="([^"]+)"/)?.[1];
 const expected=new Map<string,{description:string,locator:string}>();
 let groups=0;
 for(const m of kotlin.matchAll(/Group\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)",mapOf\((.*?)\),"([^"]+)"\)/g)){
  groups++;
  for(const x of m[4].matchAll(/(\d+) to "([^"]+)"/g)){
   const code='MID136 '+m[2].replace(' ','')+' FMI'+x[1];
   const k=m[1]+'|'+code;
   assert.ok(!expected.has(k));
   expected.set(k,{description:m[3]+': '+x[2],locator:'VolvoMid136Reference.kt / '+m[1]+' / MID 136 '+m[2]+' FMI '+x[1]+'; ACU MID 136 / '+m[2]});
  }
 }
 assert.equal(groups,89);assert.equal(expected.size,382);
 const pack=inspectIntake(read('../data/dtc-candidates/volvo-mid136-acu.json'));
 assert.equal(pack.received,382);assert.equal(pack.uniqueIdentities,382);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 assert.equal(packet.schema,1);assert.equal(packet.cards.length,382);
 const ids=new Set<string>();const diagrams=new Set<string>();
 for(const c of packet.cards){
  const key=JSON.stringify([c.protocol,c.make,c.ecu,c.variant,c.code]);
  const matches=pack.unique.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===key);
  assert.equal(matches.length,1,key);
  const [id,r]=matches[0];assert.ok(!ids.has(id));ids.add(id);
  assert.equal(r.evidence,'candidate');assert.equal(r.protocol,'J1587');assert.equal(r.source,source);
  assert.equal(r.description,expected.get(r.variant+'|'+r.code)?.description);assert.equal(r.locator,expected.get(r.variant+'|'+r.code)?.locator);
  assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.ok(l.scope.includes(c.variant));assert.ok(l.checks);assert.ok(l.meaning);assert.equal(l.wiring,null);assert.equal(l.measurements,null);assert.equal(l.location,null);
   const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/volvo-mid136-(wheel|brake|network)\.svg$/);assert.match(read('../data/dtc-editorial/'+name),/^<svg /);diagrams.add(name);
  }
  assert.ok(c.editorial.ru.checks.includes('прекратить эксплуатацию'));
 }
 assert.equal(ids.size,382);assert.equal(diagrams.size,3);
 const find=(variant:string,code:string)=>packet.cards.find((c:any)=>c.variant==='VOLVO_MID136_'+variant+'_ACU'&&c.code===code);
 assert.notEqual(find('ABS','MID136 SID7 FMI3').titleRu,find('EBS','MID136 SID7 FMI3').titleRu);
 assert.equal(find('ABS','MID136 SID11 FMI3'),undefined);
 assert.ok(find('WHEEL','MID136 SID1 FMI1').editorial.ru.checks.includes('механическую'));
 assert.ok(find('EBS','MID136 SID66 FMI3').editorial.ru.checks.includes('не считать этот код кодом блока TEBS'));
 assert.equal(packet.cards.filter((c:any)=>c.variant==='VOLVO_MID136_EBS_ACU').length,262);
 assert.equal(packet.cards.filter((c:any)=>c.variant==='VOLVO_MID136_ABS_ACU').length,30);
 assert.equal(packet.cards.filter((c:any)=>c.variant==='VOLVO_MID136_WHEEL_ACU').length,90);
});
