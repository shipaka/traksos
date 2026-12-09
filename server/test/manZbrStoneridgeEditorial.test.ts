import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('MAN ZBR and Stoneridge retain all 101 literal source-specific codes',()=>{
 const expected=new Map<string,string>();
 for(const name of ['ManZbrDafDmciReference.kt','ManDafBodyBrakeReference.kt']){
  for(const m of read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/'+name).matchAll(/TruckBulletinCode\(BulletinFamily\.(MAN_\w+),"([^"]+)","([^"]+)","([^"]+)"\)/g)){
   const key=m[1]+'|'+m[2];assert.ok(!expected.has(key));expected.set(key,m[3]);
  }
 }
 assert.equal(expected.size,101);
 const name='man-zbr-stoneridge.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,101);assert.equal(pack.uniqueIdentities,101);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.variant+'|'+r.code));assert.equal(r.protocol,'OEM');assert.equal(r.make,'MAN');assert.equal(r.evidence,'candidate');}
 assert.equal(pack.unique.filter(([,r])=>r.ecu==='ZBR').length,69);
 assert.equal(pack.unique.filter(([,r])=>r.ecu==='STONERIDGE').length,32);
 const packet=JSON.parse(read('../data/dtc-editorial/man-zbr-stoneridge-cards.json')),prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,101);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.match(read('../data/dtc-editorial/'+l.illustrations.split(' — ')[0]),/^<svg /);}
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('SPN 04400 TYPE 6').editorial.ru.scope,/не SAE FMI/);
 assert.equal(find('SPN 4400 FMI 6'),undefined);
 assert.match(find('SPN 00168 FMI 1').expectedDescription,/Повышенное/);
 assert.match(find('SPN 00168 FMI 2').expectedDescription,/Пониженное/);
 assert.match(find('SPN 06011 TYPE 8').editorial.ru.checks,/остановить двигатель/);
 assert.match(find('SPN 08104 FMI 4').editorial.ru.checks,/не изменять пробег/);
});
