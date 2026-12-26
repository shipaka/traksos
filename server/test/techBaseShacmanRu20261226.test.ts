import test from 'node:test';
import assert from 'node:assert/strict';
import {SHACMAN_RU_VARIANTS,SHACMAN_RU_MATERIALS,SHACMAN_RU_BLOCK_SCOPES} from '../src/domain/techbaseShacmanRu.ts';
import {TECHBASE_CATALOG,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {placeTechFolderEntry,makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
const docs=techBaseDirectoryForRoles(['master'],'master');
const cards=docs.filter(d=>d.id.startsWith('shacman-ru-'));
const tree=makeTechFolderDirectory(docs);
const records=tree.placements.filter(p=>p.ref.id.startsWith('shacman-ru-'));
const card=(suffix:string)=>SHACMAN_RU_MATERIALS.find(d=>d.id==='shacman-ru-'+suffix)!;
const value=(suffix:string,label:string)=>card(suffix).materialParameters?.rows.find(r=>r.label===label)?.value;
test('14 exact civilian configurations, 35 unique system cards, 52 parameter facts',()=>{
 assert.equal(SHACMAN_RU_VARIANTS.length,14);
 assert.equal(new Set(SHACMAN_RU_VARIANTS.map(v=>v.key)).size,14);
 assert.equal(cards.length,35);
 assert.equal(new Set(cards.map(d=>d.id)).size,35);
 assert.equal(TECHBASE_CATALOG.filter(d=>d.id.startsWith('shacman-ru-')).length,35);
 assert.equal(SHACMAN_RU_MATERIALS.reduce((n,d)=>n+(d.materialParameters?.rows.length??0),0),52);
 assert.equal(SHACMAN_RU_BLOCK_SCOPES.size,35);
 assert.equal(records.length,35);
 assert.equal(new Set(records.map(p=>p.series)).size,14);
 assert.ok(records.every(p=>p.brand==='shacman'&&p.channel==='checks'&&p.ref.version==='r1'));
 for(const d of cards){
  assert.equal(d.models.length,1);
  assert.ok(SHACMAN_RU_VARIANTS.some(v=>d.models.includes(v.label)));
 }
});
test('all cards exposed in real reader for master and no driver material or unconfirmed physical figures',()=>{
 const ids=new Set(cards.map(d=>d.id));
 const reader=techBaseReaderDirectory(['master'],'master').filter(d=>ids.has(d.id));
 assert.equal(reader.length,35);
 assert.ok(!techBaseReaderDirectory(['client'],'driver').some(d=>ids.has(d.id)));
 for(const d of cards){
  const detail=techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1');
  assert.ok(detail,d.id);
  assert.equal(detail.materialStructure?.coverage.location,'unconfirmed');
  assert.equal(detail.materialStructure?.coverage.diagram,'functional');
  assert.equal(detail.illustratedMaterial?.placementSketch,undefined);
  assert.equal('materialDiagnosticKey' in detail,false);
  assert.equal(detail.materialPneumaticPorts,undefined);
 }
});
test('source identity and no sibling or generic series fallback',()=>{
 for(const d of cards){
  const p=placeTechFolderEntry(d);
  assert.equal(p.length,1,d.id);
  const a=p[0],v=SHACMAN_RU_VARIANTS.find(v=>v.key===a.series)!;
  assert.ok(d.models.includes(v.label));
  assert.deepEqual(placeTechFolderEntry({...d,models:['X3000']}),[]);
  assert.deepEqual(placeTechFolderEntry({...d,models:['L3000']}),[]);
  const sibling=SHACMAN_RU_VARIANTS.find(x=>x.key!==v.key)!;
  assert.deepEqual(placeTechFolderEntry({...d,models:[sibling.label]}),[]);
  assert.deepEqual(placeTechFolderEntry({...d,vehicleMake:'Hino'}),[]);
  assert.deepEqual(placeTechFolderEntry({...d,models:[sibling.label],catalogFolder:{brand:a.brand,series:sibling.key,system:a.system,block:a.block,subtype:a.subtype}}),[]);
 }
});
test('only published example years and conflicting values remain absent',()=>{
 const known=SHACMAN_RU_VARIANTS.filter(v=>v.year);
 assert.equal(known.length,5);
 for(const d of SHACMAN_RU_MATERIALS){
  const v=SHACMAN_RU_VARIANTS.find(v=>d.models.includes(v.label))!;
  assert.equal(d.modelYearFrom,v.year);
  assert.equal(d.modelYearTo,v.year);
 }
 assert.equal(card('engine-sx418843381').materialParameters?.rows.some(r=>r.value==='220'),false);
 assert.equal(card('engine-x3000r-dump-6x4').materialParameters?.rows.some(r=>r.value==='12000'),false);
 assert.equal(card('engine-x3000r-dump-8x4').materialParameters?.rows.some(r=>r.label.includes('момент')),false);
 assert.equal(SHACMAN_RU_VARIANTS.some(v=>v.key==='l3000-dump-6x4'),false);
 assert.equal(SHACMAN_RU_VARIANTS.some(v=>v.key.includes('x3000r-mixer')),false);
 assert.equal(SHACMAN_RU_VARIANTS.some(v=>v.key==='x3000r-tractor-6x4'),false);
 assert.equal(SHACMAN_RU_VARIANTS.some(v=>v.key==='x3000r-tractor-6x6'),false);
});
test('configuration differences survive the reader and exact source URL is preserved editorially',()=>{
 assert.equal(value('engine-x6000-tractor-4x2','Мощность по каталогу'),'480');
 assert.equal(value('gearbox-x6000-tractor-6x4','Число ступеней МКПП'),'16');
 assert.equal(value('gearbox-x3000r-tractor-4x2','Число ступеней по каталогу'),'12');
 assert.equal(value('electric-x3000r-dump-6x4','Номинал генератора'),'28');
 assert.equal(value('electric-x3000r-dump-6x4','Номинал стартера'),'24');
 assert.equal(value('brakes-l3000-dump-4x2','Каналы ABS'),'4');
 assert.ok(card('gearbox-f3000-dump-6x4').warning.includes('2JSD200TA-B'));
 assert.ok(card('engine-sx42584v324').warning.includes('Cummins HOLD'));
 assert.ok(SHACMAN_RU_MATERIALS.every(d=>d.url?.startsWith('https://shacman.ru/modeli/')));
});
