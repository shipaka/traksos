import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('Volvo fuel EMS retains literal codes and separate bulletin variants',()=>{
 const source=read('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/VolvoFuelEmsReference.kt'),expected=new Map<string,string>();
 for(const m of source.matchAll(/Item\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)","([^"]+)"\)/g)){const k=m[1]+'|'+m[2];assert.ok(!expected.has(k));expected.set(k,m[3]);}
 assert.equal(expected.size,100);
 const name='volvo-fuel-ems.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,100);assert.equal(pack.uniqueIdentities,100);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.variant+'|'+r.code));assert.equal(r.protocol,'OEM');assert.equal(r.evidence,'candidate');}
 const packet=JSON.parse(read('../data/dtc-editorial/volvo-fuel-ems-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));assert.equal(prepared.length,100);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.ok(l.illustrations.startsWith('illustrations/volvo-fuel-ems.svg'));}
 assert.match(read('../data/dtc-editorial/illustrations/volvo-fuel-ems.svg'),/^<svg /);
 const find=(variant:string,code:string)=>packet.cards.find((r:any)=>r.variant===variant&&r.code===code);
 assert.ok(find('VOLVO_CR_K40914241_NA','P0087-00'));assert.ok(find('VOLVO_CR_FILTER_K01029637_NA','P0087-00'));
 assert.ok(find('VOLVO_ACM_FSB284064_NA','P2002'));assert.equal(find('VOLVO_ACM_FSB284064_NA','P2002-00'),undefined);
 assert.ok(find('VOLVO_EMS_SECONDARY_FUEL_SENSORS','P020113'));assert.equal(find('VOLVO_EMS_SECONDARY_FUEL_SENSORS','P0201-13'),undefined);
 assert.match(find('VOLVO_EMS_SECONDARY_FUEL_SENSORS','P052400').editorial.ru.checks,/остановить двигатель/);
});
