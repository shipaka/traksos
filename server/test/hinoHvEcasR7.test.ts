import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectIntake} from '../src/domain/sharedDtcIntake.ts';
import {prepareEditorialPacket} from '../src/domain/sharedDtcEditorial.ts';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const file='hino-hv-ecas-r7-20261210.json',raw=read('server/data/dtc-candidates/'+file),data=JSON.parse(raw);
const cards=JSON.parse(read('server/data/dtc-editorial/hino-hv-ecas-r7-cards.json'));
const r7=JSON.parse(read('mini-diagnostic/docs/research-data/hino-truck-r7-20261207.json'));
test('52 HV source rows grouped into 45 codes; nine secondary BLINK rows remain separate',()=>{
 const h=r7.records.filter((r:any)=>r.source==='H'),s=r7.records.filter((r:any)=>r.source==='S');
 assert.equal(h.length,52);assert.equal(s.length,9);assert.equal(data.records.length,54);
 assert.equal(data.records.filter((r:any)=>r.source_key==='H').length,45);
 assert.equal(data.records.filter((r:any)=>r.source_key==='S').length,9);
 assert.equal(data.records.reduce((n:number,r:any)=>n+r.source_rows.length,0),61);
 for(const r of data.records){const source=[...h,...s].filter((x:any)=>x.source===r.source_key&&x.code===r.code);assert.deepEqual(r.source_rows,source.map((x:any)=>({subcode:x.subcode??null,description:x.description,locator:x.locator,evidence:x.evidence,check_group:x.check_group})));assert.equal(r.source,r7.sources[r.source_key].url);assert.equal(r.evidence,'candidate');}
 const report=inspectIntake(raw);assert.equal(report.uniqueIdentities,54);assert.equal(report.duplicateRows,0);assert.deepEqual(report.conflictingIdentities,[]);
});
test('TC details are preserved, not converted to fabricated DTCs',()=>{
 const a=data.records.find((r:any)=>r.code==='P0810'),b=data.records.find((r:any)=>r.code==='P3001');
 assert.deepEqual(a.source_rows.map((r:any)=>r.subcode),['9C','9D']);assert.deepEqual(b.source_rows.map((r:any)=>r.subcode),['43','44','45','46','4A','4B','4C']);
 assert.equal(data.records.filter((r:any)=>r.source_key==='H'&&r.source_rows.some((s:any)=>s.subcode===null)).length,6);
 assert.ok(data.records.filter((r:any)=>r.source_key==='H').every((r:any)=>/^[PU][0-9A-F]{4}$/.test(r.code)&&r.hv_safety_hold));
 assert.ok(data.records.filter((r:any)=>r.source_key==='S').every((r:any)=>r.protocol==='BLINK'&&r.secondary_source&&r.code!=='1'));
});
test('editorial source identity and safety boundaries hold',()=>{
 const result=prepareEditorialPacket(cards,new Map([[file,raw]]));assert.equal(result.length,54);assert.equal(new Set(result.map(r=>r.canonicalId)).size,54);
 assert.ok(result.every(r=>!r.publicationReady&&r.rightsConfirmationRequired));
 assert.ok(cards.cards.every((c:any)=>c.editorial.ru.measurements===null&&c.editorial.ru.wiring===null&&c.editorial.en.scope.includes('unconfirmed')));
 for(const c of cards.cards.filter((c:any)=>c.ecu==='HYBRID HV ECU REFERENCE'))assert.match(c.editorial.ru.checks,/не измерять HV-цепи/);
 assert.ok(cards.cards.filter((c:any)=>c.protocol==='BLINK').every((c:any)=>c.editorial.ru.scope.includes('вторичная презентация')));
});
