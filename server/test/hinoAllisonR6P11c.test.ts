import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectIntake} from '../src/domain/sharedDtcIntake.ts';
import {prepareEditorialPacket} from '../src/domain/sharedDtcEditorial.ts';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const candidate=(f:string)=>read('server/data/dtc-candidates/'+f);
const editorial=(f:string)=>JSON.parse(read('server/data/dtc-editorial/'+f));
const research=(n:number)=>JSON.parse(read('mini-diagnostic/docs/research-data/hino-truck-r'+n+'-20261207.json'));
const a='allison-3000-4000-gen5-6.json',p='hino-p11c-w516-20261210.json',rawA=candidate(a),rawP=candidate(p),r6=research(6),r9=research(9);
const old=editorial('allison-3000-4000-cards.json'),next=editorial('allison-gen56-r6-gap-cards.json'),p11=editorial('hino-p11c-w516-cards.json');
test('65 Allison R6 pointers match existing Gen5/6 source; exactly 53 missing cards',()=>{
 const pointers=r6.records.filter((r:any)=>r.source==='D'),rows=JSON.parse(rawA).records;
 assert.equal(pointers.length,65);
 assert.ok(pointers.every((r:any)=>rows.filter((x:any)=>x.code===r.code&&x.source===r6.sources.D.url).length===1));
 const existing=pointers.filter((r:any)=>old.cards.some((c:any)=>c.package===a&&c.code===r.code));
 const missing=pointers.filter((r:any)=>!existing.some((x:any)=>x.code===r.code));
 assert.equal(existing.length,12);assert.equal(missing.length,53);
 assert.deepEqual(next.cards.map((c:any)=>c.code).sort(),missing.map((r:any)=>r.code).sort());
 assert.ok(next.cards.every((c:any)=>c.make==='ALLISON'&&c.variant==='3000/4000 GEN 5/6'&&c.editorial.en.scope.includes('Hino fitment unconfirmed')));
 const prepared=prepareEditorialPacket(next,new Map([[a,rawA]]));assert.equal(prepared.length,53);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired));
});
test('P11C P0088 retains source and monitor alias, not a second DTC',()=>{
 const data=JSON.parse(rawP),src=r9.records.filter((r:any)=>r.source==='P');assert.equal(src.length,1);assert.equal(data.records.length,1);
 const r=data.records[0];assert.equal(r.code,src[0].code);assert.equal(r.description,src[0].description);assert.equal(r.locator,src[0].locator);assert.equal(r.source,r9.sources.P.url);assert.equal(r.monitor_code,76);
 assert.equal(inspectIntake(rawP).uniqueIdentities,1);assert.equal(prepareEditorialPacket(p11,new Map([[p,rawP]])).length,1);
});
test('A465 index-only and prior Hino Aisin/ABS descriptions are not restaged',()=>{
 const pointers=r6.records.filter((r:any)=>r.source==='B');assert.equal(pointers.length,22);assert.ok(pointers.every((r:any)=>!r.description&&r.publish===false));
 assert.equal(r6.records.filter((r:any)=>['A','C'].includes(r.source)&&r.description).length,48);
 assert.ok([...next.cards,...p11.cards].every((c:any)=>c.editorial.ru.measurements===null&&c.editorial.ru.wiring===null));
});
