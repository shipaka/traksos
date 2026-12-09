import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('VECTRO and early EDC preserve all 181 archive identities with separate protocols',()=>{
 const source=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoVectroReference.kt'),expected=new Map<string,string>();
 for(const m of source.matchAll(/Group\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)",listOf\(([\d,]+)\),"([^"]+)",(\d+)\)/g))for(const f of m[4].split(',')){
  const k=m[1]+'|MID128 '+m[2].replace(' ','')+' FMI'+f;assert.ok(!expected.has(k));expected.set(k,m[3]);
 }
 for(const m of source.matchAll(/Blink\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)","([^"]+)"\)/g)){const k=m[1]+'|'+m[2];assert.ok(!expected.has(k));expected.set(k,m[3]);}
 assert.equal(expected.size,181);
 const name='volvo-vectro-edc.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,181);assert.equal(pack.uniqueIdentities,181);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 assert.equal(pack.unique.filter(([,r])=>r.protocol==='J1587').length,142);assert.equal(pack.unique.filter(([,r])=>r.protocol==='BLINK').length,39);
 for(const [,r] of pack.unique){const title=expected.get(r.variant+'|'+r.code);assert.ok(title);assert.equal(r.evidence,'candidate');if(r.protocol==='BLINK'){assert.equal(r.description,title);assert.match(r.code,/^\d+$/);}else assert.ok(r.description.startsWith(title+': '));}
 const packet=JSON.parse(read('../data/dtc-editorial/volvo-vectro-edc-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));assert.equal(prepared.length,181);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.ok(l.illustrations.startsWith('illustrations/volvo-vectro-edc.svg'));}
 assert.match(read('../data/dtc-editorial/illustrations/volvo-vectro-edc.svg'),/^<svg /);
 const find=(variant:string,code:string)=>packet.cards.find((r:any)=>r.variant===variant&&r.code===code);
 assert.match(find('VOLVO_VECTRO2_D7C','MID128 SID21 FMI2').expectedDescription,/иглы/);
 assert.match(find('VOLVO_VECTRO2_D12BC','MID128 SID21 FMI3').expectedDescription,/распредвала/);
 assert.match(find('VOLVO_VECTRO2_D7C','MID128 SID23 FMI6').expectedDescription,/Плюсовая сторона замкнута на массу/);
 assert.match(find('VOLVO_VECTRO2_D7C','MID128 SID24 FMI13').expectedDescription,/вне калибровочных/);
 assert.notEqual(find('VOLVO_D12A_BLINK_SECONDARY','11').expectedDescription,find('VOLVO_TD_EDC_SECONDARY','11').expectedDescription);
 assert.match(find('VOLVO_D12A_BLINK_SECONDARY','26').editorial.ru.checks,/совместных 26\/27/);
});
