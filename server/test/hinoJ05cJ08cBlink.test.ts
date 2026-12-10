import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectIntake} from '../src/domain/sharedDtcIntake.ts';
import {prepareEditorialPacket} from '../src/domain/sharedDtcEditorial.ts';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const file='hino-j05c-j08c-blink-20261210.json';
const raw=read('server/data/dtc-candidates/'+file),data=JSON.parse(raw);
const cards=JSON.parse(read('server/data/dtc-editorial/hino-j05c-j08c-blink-cards.json'));
const research=JSON.parse(read('mini-diagnostic/docs/research-data/hino-truck-r5-20261207.json'));
test('55 exact source C candidates, no held rows or changed literal lamp pairs',()=>{
 const source=research.records.filter((r:any)=>r.source==='C'&&r.evidence==='visual_candidate'&&r.publish===false);
 assert.equal(source.length,55);assert.equal(data.records.length,55);
 assert.equal(research.records.length-source.length,60);
 for(const [i,r] of data.records.entries()){const s=source[i];assert.equal(r.code,s.code);assert.equal(r.code,r.main_lamp+':'+r.exhaust_brake_lamp);assert.equal(r.description,s.description);assert.equal(r.qualifier,s.qualifier??null);assert.equal(r.effect,s.effect??null);assert.equal(r.source,research.sources.C.url);assert.equal(r.locator,'printed p. '+s.locator);assert.equal(r.evidence,'candidate');}
 const report=inspectIntake(raw);assert.equal(report.uniqueIdentities,55);assert.equal(report.duplicateRows,0);assert.deepEqual(report.conflictingIdentities,[]);
});
test('all editorial cards resolve exact source identity and remain unpublished',()=>{
 const result=prepareEditorialPacket(cards,new Map([[file,raw]]));
 assert.equal(result.length,55);assert.equal(new Set(result.map(r=>r.canonicalId)).size,55);
 assert.ok(result.every(r=>!r.publicationReady&&r.rightsConfirmationRequired));
 assert.ok(cards.cards.every((c:any)=>c.editorial.ru.measurements===null&&c.editorial.en.wiring===null));
});
test('combined indications and J08C-only cylinders survive without inference',()=>{
 for(const code of ['3:1&2','8:1&2','14:1&3','14:2&4'])assert.ok(cards.cards.some((c:any)=>c.code===code));
 for(const code of ['17:5','17:6','18:5','18:6']){const c=cards.cards.find((c:any)=>c.code===code);assert.match(c.editorial.ru.scope,/Только J08C, не J05C/);assert.match(c.editorial.en.scope,/J08C only, not J05C/);}
 assert.ok(cards.cards.every((c:any)=>c.protocol==='BLINK'&&c.editorial.ru.scope.includes('не подтверждены')));
});
