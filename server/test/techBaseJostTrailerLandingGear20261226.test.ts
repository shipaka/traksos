import test from 'node:test';
import assert from 'node:assert/strict';
import {JOST_TRAILER_LANDING_GEAR as cards} from '../src/domain/techbaseJostTrailerLandingGear.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseModelReferencesForOrder,techBaseDtcLinkCandidates} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';

const ids=new Set(cards.map(c=>c.id));
const byArticle=(number:string)=>cards.find(c=>c.illustratedMaterial?.part?.article===number)!;

test('21 source-scoped JOST article cards enter the real catalogue once',()=>{
 assert.equal(cards.length,21);
 assert.equal(ids.size,cards.length);
 assert.equal(new Set(cards.map(c=>c.illustratedMaterial?.part?.article)).size,cards.length);
 for(const d of cards){
  assert.equal(TECHBASE_CATALOG.filter(c=>c.id===d.id).length,1);
  assert.match(d.id,/^jost-trailer-[a-z0-9-]+$/);
  assert.ok(d.url?.startsWith('https://truck-and-trailer.jost-world-catalogues.com/landing-gear-modul/'));
  assert.ok(d.source.startsWith('JOST OEM, '));
  assert.equal(d.componentMake,'JOST');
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
 for(const model of ['Modul E-Drive','Modul B / CF / CW / CY','Modul CS','Modul CD','Modul CW']){
  assert.ok(!techBaseModelReferencesForOrder('JOST',model,2023,'electrician').some(c=>ids.has(c.id)));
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

test('electric and manual drives, distinct stabilisers and plate/foot versions remain separate',()=>{
 assert.match(byArticle('JS E7011000').title,/электродвигатель/);
 assert.match(byArticle('JS E7014400').title,/механический привод/);
 assert.match(byArticle('JS E0083700').title,/ручной привод/);
 assert.notEqual(byArticle('JS E7014400').id,byArticle('JS E0083700').id);
 assert.match(byArticle('CS 1044700R').illustratedMaterial!.notes!.signal,/Отсутствие соединительного вала/);
 assert.match(byArticle('CD1090700L').title,/односкоростная/);
 assert.match(byArticle('CD1090700R').title,/двухскоростная/);
 assert.equal(byArticle('CD1090700L').materialParameters!.rows[1].value,'1');
 assert.equal(byArticle('CD1090700R').materialParameters!.rows[1].value,'2');
 assert.match(byArticle('CF143410000').title,/S-foot/);
 assert.match(byArticle('CF143460000').title,/TC-foot/);
 assert.match(byArticle('CW161330000').title,/двойная плита/);
 assert.match(byArticle('CW161130000').title,/верхняя плита/);
 assert.ok(cards.filter(c=>c.materialParameters?.rows.some(r=>r.label.includes('Номинальное питание'))).length===1);
 assert.ok(cards.every(c=>!c.materialParameters?.rows.some(r=>/нагруз|ток|сила/i.test(r.label))));
});
test('versioned catalogue values are explicit and safely displayed, not measurement tolerances',()=>{
 const valueCount=cards.reduce((total,d)=>total+(d.materialParameters?.rows.length??0),0);
 assert.equal(valueCount,16);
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
