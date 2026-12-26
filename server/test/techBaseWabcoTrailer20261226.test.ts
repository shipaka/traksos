import test from 'node:test';
import assert from 'node:assert/strict';
import {WABCO_TRAILER_COMPONENTS as cards} from '../src/domain/techbaseWabcoTrailer.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseModelReferencesForOrder,techBaseDtcLinkCandidates} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';

const ids=new Set(cards.map(c=>c.id));
const byArticle=(number:string)=>cards.find(c=>c.illustratedMaterial?.part?.article===number)!;

test('25 source-scoped WABCO article cards enter the real catalogue once',()=>{
 assert.equal(cards.length,25);
 assert.equal(ids.size,cards.length);
 assert.equal(new Set(cards.map(c=>c.illustratedMaterial?.part?.article)).size,cards.length);
 for(const d of cards){
  assert.equal(TECHBASE_CATALOG.filter(c=>c.id===d.id).length,1);
  assert.match(d.id,/^wabco-trailer-\d{9}[0-9r]$/);
  assert.ok(d.url?.startsWith('https://www.wabco-customercentre.com/catalog/'));
  assert.ok(d.source.startsWith('WABCO Customer Centre, '));
  assert.equal(d.componentMake,'WABCO');
  assert.equal(d.vehicleMake,null);
  assert.equal(d.kind,'component');
  assert.equal(d.applicability,'component');
  assert.equal(d.modelYearFrom,undefined);
  assert.equal(d.modelYearTo,undefined);
  assert.equal(d.illustratedMaterial?.part?.fit,'unverified');
 }
});

test('the actual specialist reader exposes exact versioned materials, not external links',()=>{
 const specialist=techBaseReaderDirectory(['master'],'master').filter(d=>ids.has(d.id));
 assert.equal(specialist.length,cards.length);
 assert.ok(specialist.every(d=>!('catalogOnly' in d)&&!('url' in d)));
 for(const d of specialist){
  assert.deepEqual('illustratedRef' in d?d.illustratedRef:null,{id:d.id,version:'r1'});
  const card=techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1')!;
  assert.ok(card);
  assert.equal(card.illustratedMaterial.part?.fit,'unverified');
  assert.equal(card.materialStructure?.coverage.diagram,'functional');
  assert.equal(card.materialStructure?.coverage.location,'unconfirmed');
  assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r2'),null);
 }
});

test('no specialist cards or full material escape to driver or unrelated roles',()=>{
 for(const r of ['client','driver','insurer']){
  assert.ok(!techBaseReaderDirectory([r],'master').some(d=>ids.has(d.id)));
  for(const d of cards)assert.equal(techBaseIllustratedVersionForRoles([r],'master',d.id,'r1'),null);
 }
 assert.ok(!techBaseReaderDirectory(['master'],'driver').some(d=>ids.has(d.id)));
});

test('component references do not acquire a trailer make, truck fitment, DTC binding or order recommendation',()=>{
 const folder=makeTechFolderDirectory(techBaseReaderDirectory(['master'],'master'));
 assert.ok(!folder.placements.some(p=>ids.has(p.ref.id)));
 assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(c=>ids.has(c.doc.id)));
 for(const model of ['TEBS C','TEBS D','TEBS E','SmartBoard II']){
  assert.ok(!techBaseModelReferencesForOrder('WABCO',model,2023,'electrician').some(c=>ids.has(c.id)));
 }
});

test('original functional paths meet actual web size contracts and never imply a physical sketch',()=>{
 const pathKeys=new Set<string>();
 for(const d of cards){
  const m=d.illustratedMaterial!;
  assert.equal(m.status,'approved');
  assert.equal(m.placementSketch,undefined);
  assert.equal(m.relatedDtc,undefined);
  assert.equal(m.orderReferenceServices,undefined);
  assert.equal(m.path.length,3);
  assert.ok(m.path.every(x=>x.trim()&&x.length<=38),d.id);
  assert.ok(m.caption.length<=250);
  assert.ok(m.notes&&Object.values(m.notes).every(x=>x.trim()&&x.length<=350));
  const key=JSON.stringify(m.path);
  assert.ok(!pathKeys.has(key),d.id);
  pathKeys.add(key);
  assert.equal(d.materialStructure!.version,'r1');
  assert.equal(d.materialStructure!.coverage.parameters,d.materialParameters?.rows.length?'confirmed':'unconfirmed');
  assert.ok(d.materialStructure!.component.label.length<=100);
 }
});

test('C, D and E; PEM/REMAN/ADR, diagnostic paths kept separate',()=>{
 assert.deepEqual(byArticle('4801020000').models,['TEBS C']);
 assert.deepEqual(byArticle('4801020100').models,['TEBS D']);
 assert.deepEqual(byArticle('4801020320').models,['TEBS E']);
 assert.match(byArticle('4801020310').title,/с PEM/);
 assert.match(byArticle('4801020320').title,/без PEM/);
 assert.match(byArticle('480102060R').title,/восстановленный/);
 assert.notEqual(byArticle('4801020600').id,byArticle('480102060R').id);
 assert.match(byArticle('4801020800').materialParameters!.rows[0].value,/12\/24/);
 assert.match(byArticle('4461922100').title,/с батареей/);
 assert.match(byArticle('4461922110').title,/без батареи/);
 assert.match(byArticle('4463010230').illustratedMaterial!.notes!.signal,/ISO 7638.*K-line/);
 assert.match(byArticle('4463010030').illustratedMaterial!.notes!.signal,/не подтверждает/);
});
test('versioned catalogue values are explicit and safely displayed, not measurement tolerances',()=>{
 const valueCount=cards.reduce((total,d)=>total+(d.materialParameters?.rows.length??0),0);
 assert.equal(valueCount,30);
 for(const d of cards.filter(c=>c.materialParameters)){
  assert.equal(d.materialParameters!.version,'r1');
  const detail=techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1')!;
  assert.deepEqual(detail.materialParameters,d.materialParameters);
  for(const r of d.materialParameters!.rows){
   assert.ok(r.label&&r.label.length<=100&&r.value&&r.value.length<=60&&r.unit&&r.unit.length<=32&&r.condition&&r.condition.length<=300);
  }
  assert.equal(detail.materialPneumaticPorts,undefined);
 }
});
