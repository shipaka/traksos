import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('legacy Volvo EECU index has 135 distinct edition-specific identities',()=>{
 const source=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoLegacyEngineReference.kt');
 const expected=new Map<string,{title:string,page:string}>();
 for(const m of source.matchAll(/Component\("([^"]+)",(\d+),"([^"]+)",listOf\(([\d,]+)\),"([^"]+)"\)/g)){
  for(const f of m[4].split(',')){const k='MID128 '+m[1].replace(' ','')+' FMI'+f;assert.ok(!expected.has(k));expected.set(k,{title:m[3],page:m[2]});}
 }
 assert.equal(expected.size,135);
 const name='volvo-legacy-eecu.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,135);assert.equal(pack.uniqueIdentities,135);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 for(const [,r] of pack.unique){const x=expected.get(r.code);assert.ok(x);assert.ok(r.description.startsWith(x.title+': '));assert.ok(r.description.endsWith('стр. '+x.page+'.'));assert.equal(r.variant,'VOLVO_EECU_D9A_D12D_D16C');assert.equal(r.evidence,'candidate');}
 const packet=JSON.parse(read('../data/dtc-editorial/volvo-legacy-eecu-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,135);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.ok(l.illustrations.startsWith('illustrations/volvo-legacy-eecu.svg'));}
 assert.match(read('../data/dtc-editorial/illustrations/volvo-legacy-eecu.svg'),/^<svg /);
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('MID128 PID97 FMI14').expectedDescription,/информационный код: включён насос подкачки/);
 assert.match(find('MID128 PPID122 FMI1').expectedDescription,/недостаточная температура масла для VCB/);
 assert.match(find('MID128 PID94 FMI7').expectedDescription,/низкое давление подачи/);
 assert.match(find('MID128 SID1 FMI2').expectedDescription,/высоковольтной/);
 assert.match(find('MID128 SID6 FMI3').expectedDescription,/низковольтной/);
 assert.match(find('MID128 SID6 FMI11').expectedDescription,/точную причину сверить/);
 assert.match(find('MID128 PID100 FMI3').editorial.ru.checks,/не перенесены/);
});
