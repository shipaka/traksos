import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectIntake} from '../src/domain/sharedDtcIntake.ts';
import {prepareEditorialPacket} from '../src/domain/sharedDtcEditorial.ts';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const file='hino-bcu-r10-20261210.json',raw=read('server/data/dtc-candidates/'+file),data=JSON.parse(raw);
const cards=JSON.parse(read('server/data/dtc-editorial/hino-bcu-r10-cards.json'));
const r9=JSON.parse(read('mini-diagnostic/docs/research-data/hino-truck-r9-20261207.json'));
const r10=JSON.parse(read('mini-diagnostic/docs/research-data/hino-truck-r10-20261207.json'));
test('62 R10 descriptions refine exactly 62 R9 pointers, with original source and locator',()=>{
 const old=r9.records.filter((r:any)=>r.source==='U'&&r.scope==='S7-UNAE10C-3 burner BCU');
 const now=r10.records.filter((r:any)=>r.source==='U'&&r.relationship==='refines_R9_BCU');
 assert.equal(old.length,62);assert.equal(now.length,62);assert.equal(data.records.length,62);
 for(const [i,r] of data.records.entries()){const s=now[i];assert.equal(r.code,s.code);assert.equal(r.description,s.description);assert.equal(r.locator,s.locator);assert.equal(r.source,r10.sources.U.url);assert.equal(r.engine_reporting_code,'P141F');assert.equal(r.evidence,'candidate');assert.ok(old.some((o:any)=>o.code===r.code&&o.locator===r.locator&&o.engine_reporting_code===r.engine_reporting_code));}
 const report=inspectIntake(raw);assert.equal(report.uniqueIdentities,62);assert.equal(report.duplicateRows,0);assert.deepEqual(report.conflictingIdentities,[]);
});
test('all 62 editorial identities resolve and remain unpublished',()=>{
 const result=prepareEditorialPacket(cards,new Map([[file,raw]]));assert.equal(result.length,62);
 assert.equal(new Set(result.map(r=>r.canonicalId)).size,62);assert.ok(result.every(r=>!r.publicationReady&&r.rightsConfirmationRequired));
});
test('engine reporting alias and distinct bulletin do not become BCU DTCs or active procedures',()=>{
 assert.ok(data.records.every((r:any)=>!['P141F','P2030'].includes(r.code)));
 assert.ok(cards.cards.every((c:any)=>c.editorial.ru.meaning.includes('не отдельный код BCU')&&c.editorial.ru.measurements===null&&c.editorial.ru.wiring===null&&c.editorial.en.scope.includes('unconfirmed')));
 const combustion=cards.cards.find((c:any)=>c.code==='P140D');
 assert.match(combustion.editorial.ru.checks,/Не запускать принудительную регенерацию/);
});
