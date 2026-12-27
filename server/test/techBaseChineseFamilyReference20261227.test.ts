import test from 'node:test';
import assert from 'node:assert/strict';
import {CHINESE_REFERENCE_VARIANTS as variants,CHINESE_FAMILY_REFERENCES as cards} from '../src/domain/techbaseChineseFamilyReference.ts';
import {placeTechFolderEntry,makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';
import {techBaseDirectoryForRoles,techBaseDtcLinkCandidates,techBaseModelReferencesForOrder} from '../src/domain/techbase.ts';

test('six Chinese truck families are exact identity references without inferred fit or diagnostics',()=>{
 assert.equal(cards.length,6);assert.equal(new Set(cards.map(d=>d.id)).size,6);
 const master=techBaseDirectoryForRoles(['master'],'master');
 const driver=techBaseDirectoryForRoles(['driver'],'driver');
 const directory=makeTechFolderDirectory(master);
 for(const d of cards){
  assert.equal(d.kind,'truck');assert.equal(d.audience,'master');assert.equal(d.applicability,'model');assert.equal(d.models.length,1);
  assert.equal(d.modelYearFrom,undefined);assert.equal(d.modelYearTo,undefined);assert.equal(d.materialDiagnosticKey,undefined);assert.equal(d.materialParameters,undefined);assert.equal(d.illustratedMaterial?.part,undefined);assert.equal(d.illustratedMaterial?.relatedDtc,undefined);assert.equal(d.illustratedMaterial?.placementSketch,undefined);
  assert.match(d.url!,/^https:\/\//);assert.match(d.illustratedMaterial!.notes!.checks,/https:\/\//);
  const v=variants.find(v=>v.make===d.vehicleMake&&v.label===d.models[0])!;
  const entry=master.find(x=>x.id===d.id)!;assert.ok(entry);assert.ok(!driver.some(x=>x.id===d.id));
  const placements=placeTechFolderEntry(entry);assert.equal(placements.length,1);assert.equal(placements[0].brand,v.brand);assert.equal(placements[0].series,v.key);
  assert.equal(directory.placements.filter(p=>p.ref.id===d.id).length,1);
  assert.ok(d.illustratedMaterial!.path.every(s=>s.length<=38));assert.ok(Object.values(d.illustratedMaterial!.notes!).every(s=>s.length<=350));
  assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(x=>x.doc.id===d.id));
  assert.ok(!techBaseModelReferencesForOrder(v.make,v.label,2025,'electric').some(x=>x.id===d.id));
 }
 const legacy=master.find(x=>x.id==='dongfeng-d310-cummins-china-iv-dtc')!;
 assert.ok(legacy);
 assert.deepEqual([legacy.audience,legacy.kind,legacy.vehicleMake,legacy.models,legacy.componentMake,legacy.type,legacy.applicability],['master','truck','Dongfeng',['D310'],'Cummins','diagnostics','model']);
 assert.equal('illustratedRef' in legacy ? legacy.illustratedRef : undefined,undefined);assert.equal(legacy.catalogFolder,undefined);
 assert.ok(!driver.some(x=>x.id===legacy.id));assert.deepEqual(placeTechFolderEntry(legacy),[]);
 assert.ok(!directory.placements.some(p=>p.ref.id===legacy.id));
 assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(x=>x.doc.id===legacy.id));
});
