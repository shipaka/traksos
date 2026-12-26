import test from 'node:test';
import assert from 'node:assert/strict';
import {URAL_NEXT_6X4_VARIANTS,URAL_NEXT_6X4_MATERIALS,URAL_NEXT_6X4_BLOCK_SCOPES} from '../src/domain/techbaseUralNext6x4.ts';
import {TECHBASE_CATALOG,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
const docs=techBaseDirectoryForRoles(['master'],'master');
const cards=docs.filter(d=>d.id.startsWith('ural-next6x4-'));
const placements=makeTechFolderDirectory(docs).placements.filter(p=>p.ref.id.startsWith('ural-next6x4-'));
const material=(suffix:string)=>URAL_NEXT_6X4_MATERIALS.find(d=>d.id==='ural-next6x4-'+suffix)!;
const value=(suffix:string,label:string)=>material(suffix).materialParameters?.rows.find(r=>r.label===label)?.value;
const models=['73945-6121-01','73945-6921-01','73945-5121-01','7470-5511-01'];
test('exact four civil road variants, 23 distinct cards, 22 parameters and 88 placements',()=>{
 assert.deepEqual(URAL_NEXT_6X4_VARIANTS.map(v=>v.label),models);
 assert.equal(cards.length,23);
 assert.equal(TECHBASE_CATALOG.filter(d=>d.id.startsWith('ural-next6x4-')).length,23);
 assert.equal(new Set(cards.map(d=>d.id)).size,23);
 assert.equal(URAL_NEXT_6X4_BLOCK_SCOPES.size,23);
 assert.equal(URAL_NEXT_6X4_MATERIALS.reduce((n,d)=>n+(d.materialParameters?.rows.length??0),0),22);
 assert.equal(placements.length,88);
 assert.equal(new Set(placements.map(p=>p.series+'/'+p.ref.id)).size,88);
 assert.ok(placements.every(p=>p.brand==='ural'&&p.channel==='checks'&&p.ref.version==='r1'));
});
test('real reader is master only and no guessed year, physical drawing, DTC binding or pneumatic pin map',()=>{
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
 }
});
test('source scope prevents generic, older and other model redirect',()=>{
 for(const d of cards){
  const p=placeTechFolderEntry(d);
  assert.equal(p.length,d.models.length,d.id);
  for(const a of p){
   assert.ok(d.models.includes(a.series));
   assert.ok(URAL_NEXT_6X4_BLOCK_SCOPES.get(d.id)?.has(a.series));
   assert.equal(placeTechFolderEntry({...d,models:['УРАЛ-'+a.series]}).length,1);
   assert.equal(placeTechFolderEntry({...d,models:['Урал '+a.series]}).length,1);
  }
  for(const wrong of ['NEXT','4320','73945-5921-01','6370','C35510','73945','7470']){
   assert.deepEqual(placeTechFolderEntry({...d,models:[wrong]}),[]);
  }
  assert.deepEqual(placeTechFolderEntry({...d,vehicleMake:'КАМАЗ'}),[]);
 }
 const engine=cards.find(d=>d.id==='ural-next6x4-engine-53676')!;
 assert.deepEqual(placeTechFolderEntry({...engine,models:['7470-5511-01'],catalogFolder:{brand:'ural',series:'7470-5511-01',system:'engine',block:'control',subtype:'general'}}),[]);
 assert.deepEqual(material('engine-653').models,['7470-5511-01']);
 assert.deepEqual(material('engine-53676').models,models.slice(0,3));
});
test('source distinctions 24V/28V/12V, real fuse zones and exact two engine families',()=>{
 assert.equal(value('battery-network','Номинальное напряжение сети'),'24');
 assert.equal(value('starting-generator','Номинал генератора'),'28');
 assert.equal(value('starting-generator','Номинальный ток генератора'),'120');
 assert.equal(value('aux-socket','Номинал розетки'),'12');
 assert.equal(value('aux-socket','Максимальная мощность внешнего потребителя'),'120');
 assert.ok(material('fuses-hood').illustratedMaterial?.notes?.purpose.includes('5.6.1'));
 assert.ok(material('fuses-cab').illustratedMaterial?.notes?.purpose.includes('5.6.2'));
 assert.equal(value('engine-53676','Обороты максимальной мощности'),'2300');
 assert.equal(value('engine-653','Обороты максимальной мощности'),'1900');
});
test('contradictory warning thresholds are separate HOLD facts, no advice to drive or activate',()=>{
 const voltage=material('cluster-voltage'), air=material('cluster-air-pressure');
 assert.equal(value('cluster-voltage','Порог низкого напряжения, таблица'),'21.6');
 assert.equal(value('cluster-voltage','Порог низкого напряжения, пояснение'),'21.4');
 assert.ok(voltage.warning.includes('HOLD'));
 assert.equal(value('cluster-air-pressure','Предупреждение красной лампы'),'0.55');
 assert.equal(value('cluster-air-pressure','Нижняя граница из п.2.2.9'),'539');
 assert.ok(air.warning.includes('HOLD'));
 assert.ok(air.illustratedMaterial?.notes?.checks.includes('не разрешает продолжать движение'));
 assert.ok(material('brakes-wabco-history').illustratedMaterial?.notes?.signal.includes('ABS не действует'));
 assert.ok(material('brakes-wabco-history').illustratedMaterial?.notes?.checks.includes('Не включать диагностический режим'));
 assert.ok(material('cluster-diagnostics').illustratedMaterial?.notes?.signal.includes('Не считать его чтением всех блоков'));
 assert.ok(URAL_NEXT_6X4_MATERIALS.every(d=>d.url?.startsWith('https://shop.uralaz.ru/upload/iblock/3d8/')));
});
