import test from 'node:test';
import assert from 'node:assert/strict';
import {BPW_TRAILER_COMPONENTS as cards} from '../src/domain/techbaseBpwTrailerComponents.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseModelReferencesForOrder,techBaseDtcLinkCandidates} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';

const ids=new Set(cards.map(c=>c.id));
const byArticle=(number:string)=>cards.find(c=>c.illustratedMaterial?.part?.article===number)!;

test('23 source-scoped BPW article cards enter the real catalogue once',()=>{
 assert.equal(cards.length,23);
 assert.equal(ids.size,cards.length);
 assert.equal(new Set(cards.map(c=>c.illustratedMaterial?.part?.article)).size,cards.length);
 for(const d of cards){
  assert.equal(TECHBASE_CATALOG.filter(c=>c.id===d.id).length,1);
  assert.match(d.id,/^bpw-trailer-\d{10}$/);
  assert.ok(d.url?.startsWith('https://www.bpw.de/'));
  assert.ok(d.source.startsWith('BPW OEM, '));
  assert.equal(d.componentMake,'BPW');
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
 for(const model of ['ECO Disc TS2 3709','ECO Disc TS2 4309','ECO Plus 3','AirSave Basic 2.0','AirSave Basic Plus']){
  assert.ok(!techBaseModelReferencesForOrder('BPW',model,2023,'electrician').some(c=>ids.has(c.id)));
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

test('TS2, TSB Reman, wheel-end variants, dates and AirSave versions are distinct',()=>{
 assert.match(byArticle('09.362.72.40.0').title,/правый.*без колодок/);
 assert.match(byArticle('09.362.72.41.3').title,/левый.*с колодками/);
 assert.match(byArticle('09.362.72.42.0').title,/правый.*без колодок/);
 assert.match(byArticle('09.362.72.43.3').title,/левый.*с колодками/);
 assert.match(byArticle('09.801.08.72.1').materialParameters!.rows[0].condition,/План.*не подтверждение/);
 assert.match(byArticle('09.801.08.73.1').materialParameters!.rows[0].condition,/План.*не подтверждение/);
 assert.match(byArticle('09.801.09.77.0').title,/ET120.*B-hub/);
 assert.match(byArticle('09.801.09.78.0').title,/ET0.*S-hub/);
 assert.match(byArticle('85.362.72.03.0').illustratedMaterial!.notes!.purpose,/89.362.72.13.2/);
 assert.match(byArticle('85.362.72.03.0').illustratedMaterial!.notes!.signal,/не для автоматического поиска/);
 assert.match(byArticle('02.0130.76.30').title,/без ECE R141/);
 assert.match(byArticle('02.0130.67.30').title,/по ECE R141/);
 assert.match(byArticle('05.801.46.75.0').title,/базовый/);
 assert.match(byArticle('05.801.46.29.0').title,/Plus/);
 assert.ok(cards.every(c=>!c.materialParameters?.rows.some(r=>/нагруз|ток|давление|момент|износ/i.test(r.label))));
});
test('versioned catalogue values are explicit and safely displayed, not measurement tolerances',()=>{
 const valueCount=cards.reduce((total,d)=>total+(d.materialParameters?.rows.length??0),0);
 assert.equal(valueCount,9);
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
