import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('remaining Volvo auxiliary MID163/220/249 retain all archive identities and restrictions',()=>{
 const source=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoAuxiliaryReference.kt');
 const expected=new Map<string,string>();
 for(const m of source.matchAll(/Group\(BulletinFamily\.(VOLVO_MID(?:163|220|249)_\w+),"([^"]+)","([^"]+)",mapOf\((.*?)\),"([^"]+)",(\d+)\)/g)){
  const mid=m[1].match(/MID(\d+)/)![1];
  for(const f of m[4].matchAll(/(\d+) to "([^"]+)"/g)){
   const code='MID'+mid+' '+m[2].replace(' ','')+' FMI'+f[1],k=m[1]+'|'+code;
   assert.ok(!expected.has(k));expected.set(k,m[3]+': '+f[2]);
  }
 }
 assert.equal(expected.size,80);
 const name='volvo-immo-tacho-bbm.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,80);assert.equal(pack.uniqueIdentities,80);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 for(const [ecu,n] of [['IMMO',9],['TACHO',34],['BBM',37]] as const)assert.equal(pack.unique.filter(([,r])=>r.ecu===ecu).length,n);
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.variant+'|'+r.code));assert.equal(r.protocol,'J1587');assert.equal(r.evidence,'candidate');}
 const packet=JSON.parse(read('../data/dtc-editorial/volvo-immo-tacho-bbm-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,80);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards){
  for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);const name=l.illustrations.split(' — ')[0];assert.match(read('../data/dtc-editorial/'+name),/^<svg /);}
  if(card.ecu==='IMMO')assert.match(card.editorial.ru.checks,/не обходить противоугонную защиту/);
  if(card.ecu==='TACHO')assert.match(card.editorial.ru.checks,/не изменять данные/);
  if(card.ecu==='BBM')assert.match(card.editorial.ru.checks,/не активировать выходы принудительно/i);
 }
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 for(const code of ['MID220 PSID13 FMI14','MID220 PSID26 FMI14','MID220 PSID27 FMI14','MID220 PSID28 FMI2'])assert.match(find(code).editorial.ru.meaning,/^Событие,/);
 assert.match(find('MID249 PPID29 FMI3').editorial.ru.checks,/не являются рабочими нормами/);
 assert.match(find('MID249 PSID14 FMI2').editorial.ru.checks,/не являются рабочими нормами/);
});
