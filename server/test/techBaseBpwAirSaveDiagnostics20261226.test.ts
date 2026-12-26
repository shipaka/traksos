import test from 'node:test';
import assert from 'node:assert/strict';
import {BPW_AIRSAVE_DIAGNOSTICS as cards} from '../src/domain/techbaseBpwAirSaveDiagnostics.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseModelReferencesForOrder,techBaseDtcLinkCandidates} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';

const ids=new Set(cards.map(c=>c.id));
const byKey=(key:string)=>cards.find(c=>c.id==='bpw-airsave-diag-'+key)!;

test('9 source-scoped BPW diagnostic cards enter the real catalogue once',()=>{
 assert.equal(cards.length,9);
 assert.equal(ids.size,cards.length);
 assert.ok(cards.every(c=>c.illustratedMaterial?.part===undefined));
 for(const d of cards){
  assert.equal(TECHBASE_CATALOG.filter(c=>c.id===d.id).length,1);
  assert.match(d.id,/^bpw-airsave-diag-[a-z0-9-]+$/);
  assert.ok(d.url?.startsWith('https://www.bpw.de/'));
  assert.ok(d.source.startsWith('BPW, '));
  assert.equal(d.componentMake,'BPW');
  assert.equal(d.vehicleMake,null);
  assert.equal(d.kind,'component');
  assert.equal(d.applicability,'component');
  assert.equal(d.modelYearFrom,undefined);
  assert.equal(d.modelYearTo,undefined);
  assert.equal(d.illustratedMaterial?.part,undefined);
  assert.equal(d.catalogLiteralCode,undefined);assert.equal(d.materialDiagnosticKey,undefined);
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
  assert.equal(card.illustratedMaterial.part,undefined);
  assert.deepEqual('catalogSearchAliases' in d?d.catalogSearchAliases:undefined,cards.find(x=>x.id===d.id)!.catalogSearchAliases);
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
 for(const model of ['AirSave Control Box 141','AirSave · LED 2024','AirSave · симптоматика 2024']){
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

test('compatibility and distinct lamp semantics are source bounded',()=>{
 assert.match(byKey('141-compatibility').illustratedMaterial!.notes!.purpose,/EB\+ ≥4\.0.*TEBS ≥6.*≥6\.5.*Knorr EBS ≥2\.2/);
 assert.match(byKey('141-service-interface').illustratedMaterial!.notes!.signal,/не устанавливает протокол SAE J1939/);
 assert.match(byKey('led-flash').illustratedMaterial!.notes!.purpose,/10 минут/);
 assert.match(byKey('led-steady').illustratedMaterial!.notes!.purpose,/некомпенсируемую/);
 assert.match(byKey('141-led-optional').illustratedMaterial!.notes!.signal,/нельзя трактовать/);
 assert.ok(cards.every(d=>!d.materialParameters&&!d.materialPneumaticPorts));
});
