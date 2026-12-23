import {test} from 'node:test';
import assert from 'node:assert/strict';
import {techBaseDirectoryForRoles} from '../src/domain/techbase.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
import {filterFolderCodes} from '../../web/src/screens/techFolderCodeFilter.ts';

const docs=techBaseDirectoryForRoles(['master'],'master');
const rows=makeTechFolderDirectory(docs).placements.filter(p=>p.channel==='codes');
const climate=rows.filter(p=>p.block==='climate');
test('each climate code belongs to its declared ECU even when descriptions mention another unit',()=>{
 for(const [ecu,folder] of [['A12b','hvac-a12b'],['A13','ith-a13'],['A14','iac-a14']]){
  const expected=docs.filter(d=>d.materialDiagnosticKey?.ecu===ecu);
  assert.ok(expected.length);
  assert.deepEqual(climate.filter(p=>p.subtype===folder).map(p=>p.ref.id).sort(),expected.map(d=>d.id).sort());
 }
 for(const [folder,ecu] of [['hvac-a12b','A12b'],['ith-a13','A13']]){
  const result=filterFolderCodes(climate.filter(p=>p.subtype===folder),docs,' 31 f0 e2 ');
  assert.equal(result.length,1);
  assert.equal(docs.find(d=>d.id===result[0].ref.id)?.materialDiagnosticKey?.ecu,ecu);
 }
});
test('a conflicting ECU, folder or card revision never authorizes a match',()=>{
 const card=docs.find(d=>d.materialDiagnosticKey?.ecu==='A13')!;
 const [p]=placeTechFolderEntry(card);
 const address={brand:p.brand,series:p.series,system:p.system,block:p.block,subtype:p.subtype};
 assert.equal(placeTechFolderEntry({...card,catalogFolder:address}).length,1);
 assert.deepEqual(placeTechFolderEntry({...card,catalogFolder:{...address,subtype:'hvac-a12b'}}),[]);
 assert.deepEqual(placeTechFolderEntry({...card,materialDiagnosticKey:{code:'31F0E2',ecu:'A12b'}}),[]);
 assert.deepEqual(filterFolderCodes([p],[{...card,illustratedRef:{id:card.id,version:'r9999'}}],card.materialDiagnosticKey!.code),[]);
 assert.deepEqual(filterFolderCodes([p],[],card.materialDiagnosticKey!.code),[]);
});
test('prefix filtering preserves leading zeroes, works beyond page one and resets cleanly',()=>{
 const group=rows.filter(p=>p.block==='tcm');
 assert.ok(group.length>20);
 const key=docs.find(d=>d.id===group[20].ref.id)!.materialDiagnosticKey!;
 assert.ok(filterFolderCodes(group,docs,key.code).includes(group[20]));
 assert.ok(filterFolderCodes(group,docs,'00').length);
 assert.deepEqual(filterFolderCodes(group,docs,'00F5E3X'),[]);
 assert.deepEqual(filterFolderCodes(group,docs,' '),group);
});
