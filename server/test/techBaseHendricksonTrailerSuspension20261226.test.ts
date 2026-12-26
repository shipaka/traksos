import test from 'node:test';
import assert from 'node:assert/strict';
import {HENDRICKSON_TRAILER_SUSPENSION as cards} from '../src/domain/techbaseHendricksonTrailerSuspension.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseModelReferencesForOrder,techBaseDtcLinkCandidates} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';
const ids=new Set(cards.map(c=>c.id));
const get=(key:string)=>cards.find(c=>c.id==='hendrickson-trailer-'+key)!;
test('twenty distinct component cards in actual master catalog',()=>{
 assert.equal(ids.size,20);
 for(const d of cards){
  assert.equal(TECHBASE_CATALOG.filter(c=>c.id===d.id).length,1);
  assert.equal(d.componentMake,'Hendrickson'); assert.equal(d.vehicleMake,null);
  assert.equal(d.kind,'component');assert.equal(d.applicability,'component');
  assert.equal(d.modelYearFrom,undefined);assert.equal(d.modelYearTo,undefined);assert.equal(d.illustratedMaterial?.part,undefined);
  assert.match(d.url!,/^https:\/\/(www|micro)\.hendrickson-intl\.com\//);
 }
});
test('master reader exposes version r1 only, others denied',()=>{
 const found=techBaseReaderDirectory(['master'],'master').filter(d=>ids.has(d.id));
 assert.equal(found.length,20);
 for(const d of found){assert.ok(!('url' in d)); assert.deepEqual('illustratedRef' in d?d.illustratedRef:null,{id:d.id,version:'r1'});
 assert.ok(techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1'));assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r2'),null);
 for(const role of ['driver','client','insurer']) assert.equal(techBaseIllustratedVersionForRoles([role],'master',d.id,'r1'),null);
 }
 assert.ok(!techBaseReaderDirectory(['master'],'driver').some(d=>ids.has(d.id)));
});
test('no vehicle placement, DTC binding, or order recommendation',()=>{
 const folder=makeTechFolderDirectory(techBaseReaderDirectory(['master'],'master'));
 assert.ok(!folder.placements.some(p=>ids.has(p.ref.id)));
 assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(c=>ids.has(c.doc.id)));
 for(const d of cards)assert.ok(!techBaseModelReferencesForOrder('Hendrickson',d.models[0],2023,'electrician').some(c=>ids.has(c.id)));
});
test('original functional maps respect actual reader constraints and stay reference-only',()=>{
 for(const d of cards){const m=d.illustratedMaterial!;
 assert.equal(m.status,'approved');assert.equal(m.placementSketch,undefined);assert.equal(m.relatedDtc,undefined);assert.equal(m.orderReferenceServices,undefined);
 assert.ok(m.path.every(x=>x.trim()&&x.length<=38),d.id);
 assert.ok(m.caption.length<=250);assert.ok(Object.values(m.notes!).every(x=>x.trim()&&x.length<=350));
 assert.ok(d.materialStructure!.component.label.length<=100,d.id);
 assert.equal(d.materialStructure!.coverage.diagram,'functional');assert.equal(d.materialStructure!.coverage.location,'unconfirmed');
 assert.equal(d.materialStructure!.coverage.parameters,d.materialParameters?.rows.length?'confirmed':'unconfirmed');
 }
});
test('critical rating and geometry distinctions preserved',()=>{
 const value=(key:string,label:string)=>get(key).materialParameters!.rows.find(r=>r.label===label)!.value;
 assert.equal(value('aat30','Номинал подвески'),'30000');assert.equal(value('aat30','Номинал конструкции оси'),'25000');
 assert.equal(value('aanl23','Границы RH'),'6,5–17');
 assert.equal(value('hkant46wide','Расстояние осей'),'121');
 assert.equal(value('hkant69','Расстояние осей'),'49, 60, 72');
 assert.equal(value('hkat69','Расстояние осей'),'60, 72');assert.equal(value('hkat69','Номинал системы'),'69000');
 assert.match(get('halftraax').illustratedMaterial!.notes!.signal,/не входят/);
 assert.match(get('zmd').illustratedMaterial!.notes!.checks,/не удалять/);
});
