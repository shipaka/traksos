import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Volvo RECU preserves all 43 MID222 archive identities as non-public drafts',()=>{
 const source=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoCabRetarderReference.kt');
 const expected=new Map<string,string>();
 for(const m of source.matchAll(/Group\(BulletinFamily\.VOLVO_MID222_RETARDER_SECONDARY,"([^"]+)","([^"]+)",mapOf\((.*?)\),"([^"]+)",0\)/g)){
  for(const f of m[3].matchAll(/(\d+) to "([^"]+)"/g)){
   const code='MID222 '+m[1].replace(' ','')+' FMI'+f[1];
   assert.ok(!expected.has(code));expected.set(code,m[2]+': '+f[2]);
  }
 }
 assert.equal(expected.size,43);
 const name='volvo-recu-mid222.json',raw=read('../data/dtc-candidates/'+name);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,43);assert.equal(pack.uniqueIdentities,43);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.code));assert.equal(r.ecu,'RECU');assert.equal(r.variant,'VOLVO_MID222_RETARDER_SECONDARY');assert.equal(r.protocol,'J1587');assert.equal(r.evidence,'candidate');assert.equal(r.source,'https://www.truck-manuals.net/volvo-fault-codes/mid-222/');}
 const packet=JSON.parse(read('../data/dtc-editorial/volvo-recu-mid222-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,43);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.ok(l.illustrations.startsWith('illustrations/volvo-recu-mid222.svg'));}
 assert.match(read('../data/dtc-editorial/illustrations/volvo-recu-mid222.svg'),/^<svg /);
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('MID222 PSID254 FMI3').editorial.ru.checks,/не подтверждено/);
 assert.match(find('MID222 PPID30 FMI13').editorial.ru.checks,/не калибровать/);
 assert.match(find('MID222 SID250 FMI4').editorial.ru.checks,/J1708 с J1939/);
});
