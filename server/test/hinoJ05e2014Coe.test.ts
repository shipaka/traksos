import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectIntake} from '../src/domain/sharedDtcIntake.ts';
import {prepareEditorialPacket} from '../src/domain/sharedDtcEditorial.ts';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const file='hino-j05e-2014-coe-20261210.json',raw=read('server/data/dtc-candidates/'+file),data=JSON.parse(raw);
const cards=JSON.parse(read('server/data/dtc-editorial/hino-j05e-2014-coe-cards.json'));
const r2=JSON.parse(read('mini-diagnostic/docs/research-data/hino-truck-r2-20261207.json'));
const r8=JSON.parse(read('mini-diagnostic/docs/research-data/hino-truck-r8-20261207.json'));
test('19 R2 H and 148 R8 J exact nonheld source rows with disjoint literal codes',()=>{
 const a=r2.records.filter((r:any)=>r.source==='H'),b=r8.records.filter((r:any)=>r.source==='J'&&r.evidence!=='conflict_hold');
 assert.equal(a.length,19);assert.equal(b.length,148);assert.equal(data.records.length,167);
 assert.equal(new Set([...a,...b].map(r=>r.code)).size,167);
 for(const [i,r] of data.records.entries()){const s=[...a,...b][i],d=i<a.length?r2:r8;assert.equal(r.code,s.code);assert.equal(r.description,s.description);assert.equal(r.locator,s.locator);assert.equal(r.source,d.sources[s.source].url);assert.equal(r.source_key,s.source);assert.equal(r.evidence,'candidate');assert.equal(r.relationship,s.relationship??null);}
 const report=inspectIntake(raw);assert.equal(report.uniqueIdentities,167);assert.equal(report.duplicateRows,0);assert.deepEqual(report.conflictingIdentities,[]);
});
test('167 editorial identities match their original source, all unpublished',()=>{
 const result=prepareEditorialPacket(cards,new Map([[file,raw]]));assert.equal(result.length,167);assert.equal(new Set(result.map(r=>r.canonicalId)).size,167);
 assert.ok(result.every(r=>!r.publicationReady&&r.rightsConfirmationRequired));
});
test('conflicted EGR/VNT codes and unrelated bulletin stay outside the packet',()=>{
 const hold=r8.records.filter((r:any)=>r.evidence==='conflict_hold');assert.deepEqual(hold.map((r:any)=>r.code).sort(),['U010A','U010C']);
 assert.ok(data.records.every((r:any)=>!['U010A','U010C'].includes(r.code)&&['H','J'].includes(r.source_key)));
 assert.ok(cards.cards.every((c:any)=>c.editorial.ru.measurements===null&&c.editorial.ru.wiring===null&&c.editorial.en.scope.includes('unconfirmed')));
 const p=cards.cards.find((c:any)=>c.code==='P2458');assert.match(p.editorial.ru.checks,/не запускать принудительную регенерацию/);
});
