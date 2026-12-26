import test from 'node:test';
import assert from 'node:assert/strict';
import {SCANIA_BB_VARIANTS,SCANIA_BB_MATERIALS,SCANIA_BB_BLOCK_SCOPES} from '../src/domain/techbaseScaniaBodybuilder.ts';
import {TECHBASE_CATALOG,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
const docs=techBaseDirectoryForRoles(['master'],'master').filter(d=>d.id.startsWith('scania-bb-'));
test('28 unique references, 39 exact placements; no generic P/R or cross-brand scope',()=>{
 assert.equal(docs.length,28);
 assert.equal(new Set(TECHBASE_CATALOG.map(d=>d.id)).size,TECHBASE_CATALOG.length);
 const placements=makeTechFolderDirectory(techBaseDirectoryForRoles(['master'],'master')).placements.filter(p=>p.ref.id.startsWith('scania-bb-'));
 assert.equal(placements.length,39);
 for(const d of docs){
  const valid=placeTechFolderEntry(d);
  assert.equal(valid.length,d.models.length,d.id);
  for(const p of valid) assert.ok(p.brand==='scania'&&SCANIA_BB_BLOCK_SCOPES.get(d.id)?.has(p.series));
  for(const model of ['P','R','R420','P420','P320','R580'])assert.deepEqual(placeTechFolderEntry({...d,models:[model]}),[]);
  assert.deepEqual(placeTechFolderEntry({...d,vehicleMake:'Volvo'}),[]);
  for(const v of SCANIA_BB_VARIANTS.filter(v=>!d.models.includes(v.label))) assert.deepEqual(placeTechFolderEntry({...d,models:[v.label]}),[]);
 }
});
test('functional only, master only, no part or DTC identity or year range',()=>{
 assert.ok(!techBaseDirectoryForRoles(['client'],'driver').some(d=>d.id.startsWith('scania-bb-')));
 for(const d of docs){
  const m=techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1');
  if(!m)throw new Error(d.id);
  assert.equal(m.materialStructure?.coverage.location,'unconfirmed');
  assert.equal(m.materialStructure?.coverage.diagram,'functional');
  assert.equal(m.illustratedMaterial.placementSketch,undefined);
  assert.equal('materialDiagnosticKey' in m,false);
  assert.equal(d.modelYearFrom,undefined);
  assert.equal(d.modelYearTo,undefined);
  assert.match(d.warning,/не артикул/);
 }
});
test('final reefer source, declared optional vs standard and precise parameters',()=>{
 const get=(id:string)=>SCANIA_BB_MATERIALS.find(d=>d.id==='scania-bb-'+id)!;
 assert.equal(get('power').models.length,1);
 assert.match(get('power').url!,/factory-fitted-options/);
 assert.equal(get('power').materialParameters?.rows[0].value,'150');
 assert.equal(get('power').materialParameters?.rows[1].value,'250');
 assert.match(get('power').warning,/штатным/); assert.match(get('bci').warning,/Опция/);
 assert.equal(get('holes').models.length,2);
 assert.equal(get('holes').materialParameters?.rows[0].value,'50');
 assert.equal(get('tail-cable').models.length,1);
 assert.equal(get('tail-cable').materialParameters?.rows[0].value,'600 / 1200');
});
