import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('I-Shift service and D6B/D16A retain exact archive rows; OPUS observations stay separate',()=>{
 const root='../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/';
 const expected=new Map<string,string>();
 for(const m of read(root+'VolvoIShiftServiceReference.kt').matchAll(/Item\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)",(\w+),"([^"]+)",(\d+)\)/g))expected.set(m[1]+'|'+m[2],m[3]);
 for(const m of read(root+'VolvoD6bReference.kt').matchAll(/TruckBulletinCode\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)",\w+\)/g))expected.set(m[1]+'|'+m[2].replace(/(MID|PID|SID|FMI) /g,'$1'),m[3]);
 const d16=read(root+'VolvoD16RegionalReference.kt');
 for(const m of d16.matchAll(/TruckBulletinCode\(early,"([^"]+)","([^"]+)",D16A\)/g))expected.set('VOLVO_D16A_EDC_SAMPLE|'+m[1],m[2]);
 assert.equal(expected.size,32);
 const name='volvo-ishift-d6b-d16.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,32);assert.equal(pack.uniqueIdentities,32);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.variant+'|'+r.code));assert.equal(r.evidence,'candidate');assert.ok(!r.variant.includes('OPUS'));assert.notEqual(r.variant,'VOLVO_ISHIFT_430_13_01_NA');}
 for(const [p,n] of [['OEM',25],['J1587',3],['BLINK',4]] as const)assert.equal(pack.unique.filter(([,r])=>r.protocol===p).length,n);
 const packet=JSON.parse(read('../data/dtc-editorial/volvo-ishift-d6b-d16-cards.json')),prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,32);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.match(read('../data/dtc-editorial/'+l.illustrations.split(' — ')[0]),/^<svg /);}
 const find=(variant:string,code:string)=>packet.cards.find((r:any)=>r.variant===variant&&r.code===code);
 assert.ok(find('VOLVO_ISHIFT_CCA_2021','P1060-74'));assert.ok(find('VOLVO_ISHIFT_CLUTCH_PROTECTION_2021','P1060-74'));
 assert.match(find('VOLVO_ISHIFT_TECU_HARNESS_2022','P10AE-81').editorial.ru.checks,/совместный сценарий всех трёх/);
 assert.match(find('VOLVO_D6B_D7C_D10B_D12C_FUEL_SECONDARY','MID128 PID94 FMI1').editorial.ru.checks,/D16B не включён/);
 const notes=read('../../docs/TECHBASE_VOLVO_ISHIFT_D6B_D16_20261209.md');
 const observations=[...d16.matchAll(/TruckBulletinCode\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)",REPORT\+"#page=(\d+)"\)/g)];
 assert.equal(observations.length,14);
 for(const m of observations)assert.ok(notes.includes('| '+m[1]+' | '+m[2]+' | '+m[3]+' | '+m[4]+' |'));
});
