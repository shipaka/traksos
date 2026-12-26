import test from 'node:test';
import assert from 'node:assert/strict';
import {SAF_TIRE_PILOT_IQ as cards} from '../src/domain/techbaseSafTirePilotIq.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseModelReferencesForOrder,techBaseDtcLinkCandidates} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';
const ids=new Set(cards.map(c=>c.id));
test('exactly 12 unique SAF component references in master',()=>{
 assert.equal(ids.size,12);
 for(const d of cards){assert.equal(TECHBASE_CATALOG.filter(c=>c.id===d.id).length,1);assert.equal(d.componentMake,'SAF-HOLLAND');assert.equal(d.vehicleMake,null);assert.equal(d.kind,'component');assert.equal(d.applicability,'component');assert.equal(d.modelYearFrom,undefined);assert.equal(d.modelYearTo,undefined);assert.match(d.url!,/XL-TP40058UM-en-DE_Rev_A.pdf#page=/);}
});
test('role isolation and exact version',()=>{
 const found=techBaseReaderDirectory(['master'],'master').filter(d=>ids.has(d.id)); assert.equal(found.length,12);
 for(const d of found){assert.ok(!('url' in d)); assert.ok(techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1'));assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r2'),null);for(const role of ['driver','client','insurer']) assert.equal(techBaseIllustratedVersionForRoles([role],'master',d.id,'r1'),null);}
 assert.ok(!techBaseReaderDirectory(['master'],'driver').some(d=>ids.has(d.id)));
});
test('no physical map, executable DTC bindings, fitment or inferred order',()=>{
 assert.ok(!makeTechFolderDirectory(techBaseReaderDirectory(['master'],'master')).placements.some(p=>ids.has(p.ref.id)));
 assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(c=>ids.has(c.doc.id)));
 for(const d of cards){assert.ok(!techBaseModelReferencesForOrder('SAF-HOLLAND',d.models[0],2023,'electrician').some(c=>ids.has(c.id)));const m=d.illustratedMaterial!;assert.equal(m.placementSketch,undefined);assert.equal(m.relatedDtc,undefined);assert.equal(m.orderReferenceServices,undefined);assert.equal(m.part,undefined);assert.ok(m.path.every(x=>x.trim()&&x.length<=38),d.id);assert.ok(m.caption.length<=250);assert.ok(Object.values(m.notes!).every(x=>x.trim()&&x.length<=350));assert.equal(d.materialStructure!.coverage.diagram,'functional');assert.equal(d.materialStructure!.coverage.location,'unconfirmed');}
});
test('HOLD and transport boundaries explicit',()=>{
 const get=(k:string)=>cards.find(c=>c.id.endsWith('-'+k))!;
 assert.match(get('temp-hold').illustratedMaterial!.notes!.signal,/HOLD/);
 assert.match(get('power-hold').illustratedMaterial!.notes!.signal,/Не конструировать/);
 assert.match(get('wireless').illustratedMaterial!.notes!.signal,/Не подтверждает Bluetooth/);
 assert.match(get('history').illustratedMaterial!.notes!.signal,/не равно нулю/);
});
