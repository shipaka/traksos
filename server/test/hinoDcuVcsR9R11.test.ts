import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectIntake} from '../src/domain/sharedDtcIntake.ts';
import {prepareEditorialPacket} from '../src/domain/sharedDtcEditorial.ts';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const candidate=(f:string)=>JSON.parse(read('server/data/dtc-candidates/'+f));
const research=(n:number)=>JSON.parse(read('mini-diagnostic/docs/research-data/hino-truck-r'+n+'-20261207.json'));
const file='hino-dcu-vcs-r9r11-20261210.json',raw=read('server/data/dtc-candidates/'+file),data=JSON.parse(raw);
const cards=JSON.parse(read('server/data/dtc-editorial/hino-dcu-vcs-r9r11-cards.json'));
const r9=research(9),r11=research(11);
test('eight DCU gaps and thirteen separate VCS source rows, no restaging of described overlaps or pointers',()=>{
 const old=new Set([...candidate('hino-dcu-oem-corrections-20261207.json').records,...candidate('hino-vcs-hybrid-dcu-20261207.json').records].map((r:any)=>r.code));
 const a=r11.records.filter((r:any)=>r.description&&!old.has(r.code)),b=r9.records.filter((r:any)=>r.source==='U'&&r.scope==='S7-UNAE10C-3 vehicle VCS');
 assert.equal(a.length,8);assert.equal(b.length,13);assert.equal(data.records.length,21);
 assert.equal(r11.records.filter((r:any)=>r.description&&old.has(r.code)).length,22);
 assert.equal(r11.records.filter((r:any)=>!r.description).length,34);
 for(const [i,r] of data.records.entries()){const s=[...a,...b][i],d=i<a.length?r11:r9;assert.equal(r.code,s.code);assert.equal(r.description,s.description);assert.equal(r.locator,s.locator);assert.equal(r.source,d.sources.U.url);assert.equal(r.meaning_locator,s.meaning_locator??null);assert.equal(r.evidence,'candidate');}
 assert.deepEqual(data.manual_group,r11.scope_correction);
 const report=inspectIntake(raw);assert.equal(report.uniqueIdentities,21);assert.equal(report.duplicateRows,0);assert.deepEqual(report.conflictingIdentities,[]);
});
test('same literal P0562 is kept in separate controllers with different source meaning',()=>{
 const result=prepareEditorialPacket(cards,new Map([[file,raw]]));assert.equal(result.length,21);assert.equal(new Set(result.map(r=>r.canonicalId)).size,21);
 const shared=data.records.filter((r:any)=>r.code==='P0562');assert.equal(shared.length,2);assert.notEqual(shared[0].ecu,shared[1].ecu);assert.notEqual(shared[0].description,shared[1].description);
 assert.ok(result.every(r=>!r.publicationReady&&r.rightsConfirmationRequired));
});
test('no physical pinouts or service limits; exact hardware and fitment remain unresolved',()=>{
 assert.ok(cards.cards.every((c:any)=>c.editorial.ru.measurements===null&&c.editorial.ru.wiring===null&&c.editorial.en.scope.includes('unconfirmed')));
 assert.equal(data.manual_group.publish,false);
});
