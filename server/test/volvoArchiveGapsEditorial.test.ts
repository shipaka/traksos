import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('remaining Volvo archive gaps keep 43 distinct scoped identities',()=>{
 const root='../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/',expected=new Map<string,string>();
 for(const path of ['VolvoDafAutocomReference.kt','VolvoServiceRepair.kt','TruckBulletinCatalog.kt']){
  for(const m of read(root+path).matchAll(/TruckBulletinCode\(BulletinFamily\.(VOLVO_\w+),"([^"]+)","([^"]+)",(?:"[^"]+"|VOLVO_SCR|VOLVO_TRANS)\)/g)){
   const key=m[1]+'|'+m[2].replace(/(MID|PID|SID|PSID|PPID|FMI) /g,'$1');assert.ok(!expected.has(key));expected.set(key,m[3]);
  }
 }
 assert.equal(expected.size,43);
 const name='volvo-archive-gaps.json',raw=read('../data/dtc-candidates/'+name),pack=inspectIntake(raw);
 assert.equal(pack.received,43);assert.equal(pack.uniqueIdentities,43);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.variant+'|'+r.code));assert.equal(r.evidence,'candidate');}
 const packet=JSON.parse(read('../data/dtc-editorial/volvo-archive-gaps-cards.json')),prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,43);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.ok(l.illustrations.startsWith('illustrations/volvo-archive-gaps.svg'));}
 assert.match(read('../data/dtc-editorial/illustrations/volvo-archive-gaps.svg'),/^<svg /);
 const find=(variant:string,code:string)=>packet.cards.find((r:any)=>r.variant===variant&&r.code===code);
 assert.match(find('VOLVO_ISHIFT_2009_NA','MID130 PID158 FMI0').editorial.ru.checks,/не применять к европейской 24/);
 assert.match(find('VOLVO_ISHIFT_2009_NA','MID130 PID37 FMI0').editorial.ru.checks,/не рабочие нормы/);
 assert.ok(find('VOLVO_ISHIFT_CD','MID130 PID160 FMI1'));assert.ok(find('VOLVO_ISHIFT_2009_NA','MID130 PID160 FMI1'));
 assert.match(find('VOLVO_US17_US20','P207F-00').editorial.ru.checks,/обоих активных кодов/);
});
