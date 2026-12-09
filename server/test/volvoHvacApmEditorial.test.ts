import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Volvo auxiliary HVAC and APM preserve exact archive rows and safety gates',()=>{
 const source=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoAuxiliaryReference.kt');
 const expected=new Map<string,string>();
 for(const m of source.matchAll(/Group\(BulletinFamily\.(VOLVO_MID(?:146|185)_\w+),"([^"]+)","([^"]+)",mapOf\((.*?)\),"([^"]+)",(\d+)\)/g)){
  const mid=m[1].includes('185')?185:146;
  for(const f of m[4].matchAll(/(\d+) to "([^"]+)"/g)){
   const code='MID'+mid+' '+m[2].replace(' ','')+' FMI'+f[1],k=m[1]+'|'+code;
   assert.ok(!expected.has(k));expected.set(k,m[3]+': '+f[2]);
  }
 }
 assert.equal(expected.size,86);
 const name='volvo-hvac-apm.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,86);assert.equal(pack.uniqueIdentities,86);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 assert.equal(pack.unique.filter(([,r])=>r.ecu==='HVAC').length,23);
 assert.equal(pack.unique.filter(([,r])=>r.ecu==='APM').length,63);
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.variant+'|'+r.code));assert.equal(r.protocol,'J1587');assert.equal(r.evidence,'candidate');}
 const packet=JSON.parse(read('../data/dtc-editorial/volvo-hvac-apm-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,86);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards){
  for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);const name=l.illustrations.split(' — ')[0];assert.match(read('../data/dtc-editorial/'+name),/^<svg /);}
  if(card.ecu==='APM'){assert.match(card.editorial.ru.meaning,/^Предварительно:/);assert.match(card.editorial.ru.checks,/не вскрывать пневматику под давлением/);}
 }
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('MID146 SID2 FMI3').editorial.ru.checks,/страницы 13/);
 assert.match(find('MID146 SID22 FMI4').editorial.ru.checks,/страницы 38/);
 assert.match(find('MID185 PPID294 FMI12').editorial.ru.meaning,/Низкое давление при движении/);
});
