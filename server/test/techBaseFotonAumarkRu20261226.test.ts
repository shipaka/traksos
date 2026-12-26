import test from 'node:test';
import assert from 'node:assert/strict';
import {FOTON_AUMARK_RU_VARIANTS,FOTON_AUMARK_RU_MATERIALS,FOTON_AUMARK_RU_BLOCK_SCOPES} from '../src/domain/techbaseFotonAumarkRu.ts';
import {TECHBASE_CATALOG,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
const docs=techBaseDirectoryForRoles(['master'],'master').filter(d=>d.id.startsWith('foton-aumark-ru-'));
const paths=makeTechFolderDirectory(docs).placements;
const m=(id:string)=>FOTON_AUMARK_RU_MATERIALS.find(d=>d.id==='foton-aumark-ru-'+id)!;
test('seven strict configurations and distinct new cards, no duplicate paths',()=>{
 assert.equal(FOTON_AUMARK_RU_VARIANTS.length,7);
 assert.equal(docs.length,FOTON_AUMARK_RU_MATERIALS.length);
 assert.equal(new Set(docs.map(x=>x.id)).size,docs.length);
 assert.equal(TECHBASE_CATALOG.filter(x=>x.id.startsWith('foton-aumark-ru-')).length,docs.length);
 assert.equal(paths.length,docs.reduce((n,x)=>n+x.models.length,0));
 assert.equal(new Set(paths.map(p=>p.series+'/'+p.ref.id)).size,paths.length);
 assert.ok(paths.every(p=>p.brand==='foton'&&p.channel==='checks'&&p.ref.version==='r1'));
});
test('exact scopes exclude sibling and generic series or cross-brand spoof',()=>{
 for(const d of docs){
  const valid=placeTechFolderEntry(d);
  assert.equal(valid.length,d.models.length,d.id);
  for(const p of valid) assert.ok(FOTON_AUMARK_RU_BLOCK_SCOPES.get(d.id)?.has(p.series));
  for(const model of ['S85','S100','S120','Aumark','M4L','S35','D18','M12']){
   assert.deepEqual(placeTechFolderEntry({...d,models:[model]}),[]);
  }
  const sibling=FOTON_AUMARK_RU_VARIANTS.find(v=>!d.models.includes(v.label));
  if(sibling){
   assert.deepEqual(placeTechFolderEntry({...d,models:[sibling.label]}),[]);
   const a=valid[0];
   assert.deepEqual(placeTechFolderEntry({...d,models:[sibling.label],catalogFolder:{brand:a.brand,series:sibling.key,system:a.system,block:a.block,subtype:a.subtype}}),[]);
  }
  assert.deepEqual(placeTechFolderEntry({...d,vehicleMake:'Shacman'}),[]);
 }
});
test('reader factual maps, no driver leak, no guessed scope or DTC',()=>{
 const ids=new Set(docs.map(d=>d.id));
 assert.equal(techBaseReaderDirectory(['master'],'master').filter(d=>ids.has(d.id)).length,docs.length);
 assert.ok(!techBaseReaderDirectory(['client'],'driver').some(d=>ids.has(d.id)));
 for(const d of docs){
  const detail=techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1');
  assert.ok(detail,d.id);
  assert.equal(detail.materialStructure?.coverage.location,'unconfirmed');
  assert.equal(detail.materialStructure?.coverage.diagram,'functional');
  assert.equal(detail.illustratedMaterial.placementSketch,undefined);
  assert.equal('materialDiagnosticKey' in detail,false);
  assert.equal(d.modelYearFrom,undefined);
  assert.equal(d.modelYearTo,undefined);
 }
});
test('different mechanical variants and correction isolated',()=>{
 assert.equal(m('engine-5154').models.length,5);
 assert.equal(m('engine-5168').models.length,2);
 assert.ok(m('engine-5154').warning.includes('158'));
 assert.ok(m('engine-5168').warning.includes('168'));
 assert.equal(m('gearbox-axle-4300').models.length,3);
 assert.equal(m('gearbox-axle-4875').models.length,4);
 assert.equal(m('axes-tire215').models.length,1);
 assert.equal(m('cab-day').models.length,3);
 assert.equal(m('cab-sleeper').models.length,4);
 assert.deepEqual(m('inspection-campaign').materialParameters?.rows.map(r=>r.value),['3488','446']);
 assert.ok(FOTON_AUMARK_RU_MATERIALS.every(d=>d.url?.startsWith('https://aumark-trucks.ru/')));
});
