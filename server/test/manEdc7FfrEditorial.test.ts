import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('MAN EDC7 FFR retains literal source fault types and separates incomplete SPN index',()=>{
 const source=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/ManEdcFfrReference.kt');
 const entries=[...source.matchAll(/TruckBulletinCode\(BulletinFamily\.(MAN_\w+),"([^"]+)","([^"]+)","([^"]+)"\)/g)];
 const partial=entries.filter(m=>m[1]==='MAN_EDC7_SPN_PARTIAL');
 const exact=entries.filter(m=>m[1]!=='MAN_EDC7_SPN_PARTIAL');
 assert.equal(partial.length,78);assert.equal(exact.length,30);
 const expected=new Map(exact.map(m=>[m[1]+'|'+m[2],m[3]]));
 const name='man-edc7-ffr.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,30);assert.equal(pack.uniqueIdentities,30);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.variant+'|'+r.code));assert.equal(r.protocol,'OEM');assert.equal(r.evidence,'candidate');assert.notEqual(r.variant,'MAN_EDC7_SPN_PARTIAL');}
 const packet=JSON.parse(read('../data/dtc-editorial/man-edc7-ffr-cards.json')),prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,30);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.ok(l.illustrations.startsWith('illustrations/man-edc7-ffr.svg'));}
 assert.match(read('../data/dtc-editorial/illustrations/man-edc7-ffr.svg'),/^<svg /);
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('SPN 651 FMI 1').editorial.ru.checks,/Не назначать цилиндр/);
 assert.match(find('FFR 00033 06').editorial.ru.scope,/не SAE FMI/);
 assert.ok(find('FFR 03277 00'));assert.equal(find('FFR 3277 0'),undefined);
 const doc=read('../../docs/TECHBASE_MAN_EDC7_FFR_20261209.md');
 for(const m of partial)assert.ok(doc.includes('| '+m[2]+' | '+m[3]+' |'));
});
