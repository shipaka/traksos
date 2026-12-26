import test from 'node:test';
import assert from 'node:assert/strict';
import {WABCO_TRAILER_DIAGNOSTIC_FUNCTIONS as cards} from '../src/domain/techbaseWabcoTrailerDiagnosticFunctions.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseModelReferencesForOrder,techBaseDtcLinkCandidates} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';

const ids=new Set(cards.map(c=>c.id));
const byKey=(key:string)=>cards.find(c=>c.id==='wabco-trailer-diag-'+key)!;

test('12 source-scoped WABCO diagnostic cards enter the real catalogue once',()=>{
 assert.equal(cards.length,12);
 assert.equal(ids.size,cards.length);
 assert.ok(cards.every(c=>c.illustratedMaterial?.part===undefined));
 for(const d of cards){
  assert.equal(TECHBASE_CATALOG.filter(c=>c.id===d.id).length,1);
  assert.match(d.id,/^wabco-trailer-diag-[a-z0-9-]+$/);
  assert.ok(d.url?.startsWith('https://www.wabco-customercentre.com/catalog/docs/'));
  assert.ok(d.source.startsWith('WABCO/ZF, '));
  assert.equal(d.componentMake,'WABCO');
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
 for(const model of ['TEBS E','TEBS D / E · ODR-Tracker','OptiTire · прицеп','iEBS / OptiTire integrated']){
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

test('different diagnostic states and dated firmware/hardware boundaries remain explicit',()=>{
 assert.match(byKey('tebs-ignition-lamp').illustratedMaterial!.notes!.checks,/Не выезжать специально/);
 assert.match(byKey('tebs-aux-backup').illustratedMaterial!.notes!.signal,/не подтверждает исправность/);
 assert.match(byKey('optilink-e7').illustratedMaterial!.notes!.purpose,/не поддерживается начиная с E7/);
 assert.match(byKey('odr-event-vs-fault').illustratedMaterial!.notes!.signal,/не равно активному числовому DTC/);
 assert.match(byKey('odr-unavailable-field').illustratedMaterial!.notes!.signal,/нельзя записывать как ноль/);
 assert.ok(byKey('optitire-no-reception').catalogSearchAliases!.includes('No reception'));
 assert.match(byKey('optitire-no-reception').illustratedMaterial!.notes!.purpose,/не означает автоматически низкое давление/);
 assert.match(byKey('optitire-sensor-battery').illustratedMaterial!.notes!.signal,/отличается от сообщения о низком давлении/);
 assert.match(byKey('optitire-range-extender').illustratedMaterial!.notes!.signal,/не выполняют одинаковую функцию/);
 assert.match(byKey('iebs-tyre-colours').illustratedMaterial!.notes!.signal,/Не переносить эту семантику в Mini/);
 assert.deepEqual(byKey('optitire-wheel-capacity').materialParameters!.rows.map(x=>x.value),['до 20','до 32']);
 assert.deepEqual(byKey('optitire-split-mode').materialParameters!.rows.map(x=>x.value),['2']);
 assert.ok(cards.filter(c=>c.materialParameters).length===2);
});
test('versioned catalogue values are explicit and safely displayed, not measurement tolerances',()=>{
 const valueCount=cards.reduce((total,d)=>total+(d.materialParameters?.rows.length??0),0);
 assert.equal(valueCount,3);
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
