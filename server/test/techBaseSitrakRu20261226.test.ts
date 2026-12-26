import test from 'node:test';
import assert from 'node:assert/strict';
import {SITRAK_RU_VARIANTS,SITRAK_RU_MATERIALS,SITRAK_RU_BLOCK_SCOPES} from '../src/domain/techbaseSitrakRu.ts';
import {TECHBASE_CATALOG,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';

const directory=techBaseDirectoryForRoles(['master'],'master');
const cards=directory.filter(d=>d.id.startsWith('sitrak-ru-'));
const placements=makeTechFolderDirectory(directory).placements.filter(p=>p.ref.id.startsWith('sitrak-ru-'));
const material=(suffix:string)=>SITRAK_RU_MATERIALS.find(d=>d.id==='sitrak-ru-'+suffix)!;
const value=(suffix:string,label:string)=>material(suffix).materialParameters?.rows.find(r=>r.label===label)?.value;
test('10 named civilian configurations, 23 distinct cards and 40 exact placements',()=>{
 assert.equal(SITRAK_RU_VARIANTS.length,10);
 assert.equal(new Set(SITRAK_RU_VARIANTS.map(v=>v.key)).size,10);
 assert.equal(cards.length,23);
 assert.equal(new Set(cards.map(d=>d.id)).size,23);
 assert.equal(TECHBASE_CATALOG.filter(d=>d.id.startsWith('sitrak-ru-')).length,23);
 assert.equal(SITRAK_RU_MATERIALS.reduce((n,d)=>n+(d.materialParameters?.rows.length??0),0),29);
 assert.equal(SITRAK_RU_BLOCK_SCOPES.size,23);
 assert.equal(placements.length,40);
 assert.equal(new Set(placements.map(p=>p.series)).size,10);
 assert.equal(new Set(placements.map(p=>p.series+'/'+p.ref.id)).size,40);
 assert.ok(placements.every(p=>p.brand==='sitrak'&&p.channel==='checks'&&p.ref.version==='r1'));
});
test('shared scope is exact: no generic fallback, no C9H, no sibling or cross-make relocation',()=>{
 for(const d of cards){
  const valid=placeTechFolderEntry(d);
  assert.equal(valid.length,d.models.length,d.id);
  for(const p of valid){
   const variant=SITRAK_RU_VARIANTS.find(v=>v.key===p.series)!;
   assert.ok(d.models.includes(variant.label));
   assert.ok(SITRAK_RU_BLOCK_SCOPES.get(d.id)?.has(variant.key));
   assert.equal(placeTechFolderEntry({...d,models:[variant.label]}).length,1);
  }
  for(const model of ['C7H','C7H MAX','C9H','C7H 6x6','C7H 8x8']){
   assert.deepEqual(placeTechFolderEntry({...d,models:[model]}),[]);
  }
  const sibling=SITRAK_RU_VARIANTS.find(v=>!d.models.includes(v.label))!;
  const a=valid[0];
  assert.deepEqual(placeTechFolderEntry({...d,models:[sibling.label]}),[]);
  assert.deepEqual(placeTechFolderEntry({...d,models:[sibling.label],catalogFolder:{brand:a.brand,series:sibling.key,system:a.system,block:a.block,subtype:a.subtype}}),[]);
  assert.deepEqual(placeTechFolderEntry({...d,vehicleMake:'Shacman'}),[]);
 }
});
test('all actual specialist reader details use factual parameters, functional map and no physical or DTC binding',()=>{
 const ids=new Set(cards.map(d=>d.id));
 assert.equal(techBaseReaderDirectory(['master'],'master').filter(d=>ids.has(d.id)).length,23);
 assert.ok(!techBaseReaderDirectory(['client'],'driver').some(d=>ids.has(d.id)));
 for(const d of cards){
  const m=techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1');
  assert.ok(m,d.id);
  assert.equal(m.materialStructure?.coverage.location,'unconfirmed');
  assert.equal(m.materialStructure?.coverage.diagram,'functional');
  assert.equal(m.illustratedMaterial.placementSketch,undefined);
  assert.equal('materialDiagnosticKey' in m,false);
  assert.equal(m.materialPneumaticPorts,undefined);
  assert.equal(d.modelYearFrom,undefined);
  assert.equal(d.modelYearTo,undefined);
  assert.ok(d.warning.includes('не год изготовления'));
 }
});
test('diesel variants distinct, gas engine shared by exact label, old LNG and new gas S-AMT never conflated',()=>{
 assert.equal(value('engine-max24-480','Мощность при 1900 об/мин'),'353');
 assert.equal(value('engine-max24-540','Мощность при 1900 об/мин'),'397');
 assert.equal(value('engine-max24-540','Максимальный момент при 1050–1350 об/мин'),'2500');
 assert.equal(value('engine-mt134651','Степень сжатия'),'11.5');
 assert.equal(material('engine-mt134651').models.length,5);
 assert.equal(material('engine-mt134651').materialParameters?.rows.some(r=>r.label.includes('110 об/мин')),false);
 assert.ok(material('gearbox-c7h24-lng').title.includes('HW25716XAL'));
 assert.equal(material('gearbox-max26-gas').models.length,2);
 assert.equal(material('gearbox-max26-gas').materialParameters,undefined);
 assert.ok(material('gearbox-dump26-gas').title.includes('ручное'));
 assert.equal(material('gearbox-dump26-gas').models.length,2);
});
test('announced examples are distinguished, options not guaranteed, old fuel volumes do not spill',()=>{
 assert.equal(SITRAK_RU_VARIANTS.filter(v=>v.edition==='announced2026').length,3);
 assert.equal(SITRAK_RU_VARIANTS.filter(v=>v.edition==='market2026').length,4);
 assert.equal(SITRAK_RU_VARIANTS.filter(v=>v.edition==='presented2024').length,3);
 assert.equal(value('gearbox-max26-480','Число ступеней'),'16');
 assert.equal(value('gearbox-max26-480','Заявленный межсервисный интервал КПП'),'240000');
 assert.ok(material('gearbox-max26-480').warning.includes('Анонс экспоната'));
 assert.equal(value('gearbox-special26','Передач вперёд'),'12');
 assert.equal(value('axes-road26','Передаточное отношение ведущих мостов'),'4.2');
 assert.equal(value('axes-rock26','Передаточное отношение ведущих мостов'),'5.92');
 assert.ok(material('adas-max26-gas').illustratedMaterial?.notes?.purpose.includes('опции'));
 assert.equal(material('fuel-max24').models.length,2);
 assert.equal(material('fuel-c7h24-lng').models.length,1);
 assert.ok(SITRAK_RU_MATERIALS.every(d=>d.url?.startsWith('https://sitrak.ru/')));
});
