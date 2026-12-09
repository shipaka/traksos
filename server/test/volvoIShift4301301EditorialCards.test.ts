import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
const kotlin=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoIShift2012Reference.kt');
const file='volvo-ishift-4301301.json';
const raw=read('../data/dtc-candidates/'+file);
const packet=JSON.parse(read('../data/dtc-editorial/volvo-ishift-4301301-cards.json'));
test('I-Shift 2012 NA source rows preserve page and exact FTB without protocol conversion',()=>{
 const source=kotlin.match(/private const val SOURCE="([^"]+)"/)?.[1];
 const expected=new Map<string,{description:string,locator:string,source:string}>();
 let groups=0;
 for(const m of kotlin.matchAll(/Group\("([^"]+)",(\d+),"([^"]+)",mapOf\((.*?)\),"([^"]+)"\)/g)){
  groups++;
  for(const x of m[4].matchAll(/"([^"]+)" to "([^"]+)"/g)){
   const code=m[1]+'-'+x[1];assert.ok(!expected.has(code));
   expected.set(code,{description:m[3]+': '+x[2],locator:'Volvo 430-13-01 (2012), p.'+m[2]+'; VolvoIShift2012Reference.kt / '+code,source:source+'#page='+m[2]});
  }
 }
 assert.equal(groups,65);assert.equal(expected.size,143);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,143);assert.equal(pack.uniqueIdentities,143);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const prepared=prepareEditorialPacket(packet,new Map([[file,raw]]));
 assert.equal(prepared.length,143);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const [,r] of pack.unique){
  assert.equal(r.protocol,'OEM');assert.equal(r.variant,'VOLVO_ISHIFT_430_13_01_NA');assert.equal(r.evidence,'candidate');
  assert.equal(r.description,expected.get(r.code)?.description);assert.equal(r.locator,expected.get(r.code)?.locator);assert.equal(r.source,expected.get(r.code)?.source);
 }
 const diagrams=new Set<string>();
 for(const c of packet.cards){
  for(const l of [c.editorial.ru,c.editorial.en]){
   assert.ok(l.scope.includes('430-13-01'));assert.equal(l.wiring,null);assert.equal(l.location,null);
   const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/volvo-ishift-4301301-(clutch|gear|signals)\.svg$/);assert.match(read('../data/dtc-editorial/'+name),/^<svg /);diagrams.add(name);
  }
 }
 assert.equal(diagrams.size,3);
 const find=(code:string)=>packet.cards.find((c:any)=>c.code===code);
 assert.ok(find('P1052-54'));assert.equal(find('P105254'),undefined);
 assert.ok(find('P1058-18').editorial.ru.checks.includes('Противоречие FTB'));
 assert.ok(find('P1059-18').editorial.ru.checks.includes('Противоречие FTB'));
 assert.ok(find('P1075-75').editorial.ru.checks.includes('не пытаться принудительно включить нейтраль'));
 assert.ok(find('P1059-98').editorial.ru.measurements.includes('не воспроизводить'));
 assert.ok(find('U3003-16').editorial.ru.measurements.includes('не норма для 24 В'));
 assert.notEqual(find('P1066-17').titleRu,find('P1067-17').titleRu);
 assert.equal(packet.cards.filter((c:any)=>c.editorial.ru.measurements!==null).length,12);
 const changed=structuredClone(packet);changed.cards[0].code='P105017';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[file,raw]])),/Missing or ambiguous source row/);
});
