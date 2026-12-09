import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
const kotlin=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoModernReference.kt');
const file='volvo-modern-scoped.json';
const raw=read('../data/dtc-candidates/'+file);
const packet=JSON.parse(read('../data/dtc-editorial/volvo-modern-scoped-cards.json'));
test('modern Volvo archive rows remain separated by observed, secondary and bulletin scope',()=>{
 const urls=new Map([...kotlin.matchAll(/private const val (\w+)="([^"]+)"/g)].map(m=>[m[1],m[2]]));
 const expected=new Map<string,{title:string,source:string|undefined}>();
 for(const m of kotlin.matchAll(/TruckBulletinCode\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)",(\w+)\)/g)){
  const key=m[1]+'|'+m[2];assert.ok(!expected.has(key));expected.set(key,{title:m[3],source:urls.get(m[4])});
 }
 for(const m of kotlin.matchAll(/Secondary\("([^"]+)","([^"]+)","([^"]+)"\)/g)){
  const key='VOLVO_ACM_PCODE_SECONDARY|'+m[1];assert.ok(!expected.has(key));expected.set(key,{title:m[2],source:urls.get('SECONDARY')});
 }
 assert.equal(expected.size,109);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,109);assert.equal(pack.uniqueIdentities,109);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const prepared=prepareEditorialPacket(packet,new Map([[file,raw]]));
 assert.equal(prepared.length,109);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const [,r] of pack.unique){
  const k=r.variant+'|'+r.code;assert.equal(r.description,expected.get(k)?.title);assert.equal(r.source,expected.get(k)?.source);
  assert.equal(r.protocol,'OEM');assert.equal(r.evidence,'candidate');assert.ok(r.locator.includes(r.code)&&r.locator.includes(r.variant));
 }
 const diagrams=new Set<string>();
 for(const c of packet.cards)for(const l of [c.editorial.ru,c.editorial.en]){
  assert.equal(l.wiring,null);assert.equal(l.location,null);assert.equal(l.measurements,null);
  const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/volvo-modern-(fuses|lighting|acm|fuel|signals)\.svg$/);assert.match(read('../data/dtc-editorial/'+name),/^<svg /);diagrams.add(name);
 }
 assert.equal(diagrams.size,5);
 const find=(code:string)=>packet.cards.find((c:any)=>c.code===code);
 assert.notEqual(find('P0562-00').variant,find('P056200').variant);
 assert.match(find('B156516').titleRu,/F41: низкое напряжение/);
 assert.notEqual(find('B157972').titleRu,find('B157973').titleRu);
 assert.match(find('B15AE34').editorial.ru.checks,/подтип 34/);
 assert.match(find('C106215').editorial.ru.checks,/ISO 7638/);
 assert.match(find('P008A-00').editorial.ru.checks,/совместно активных/);
 assert.match(find('P21CA-00').editorial.ru.checks,/не переносить нормы/);
 const changed=structuredClone(packet);changed.cards[0].code='P21CA00';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[file,raw]])),/Missing or ambiguous source row/);
});
