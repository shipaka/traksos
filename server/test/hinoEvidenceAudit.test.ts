import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HINO_WORKSHOP_REFERENCE_FILES,buildHinoWorkshopReferences} from '../src/domain/hinoWorkshopReferences.ts';
import {HINO_EQUIPMENT_FILES,buildHinoEquipmentReferences} from '../src/domain/hinoEquipmentReferences.ts';
import {auditHinoEvidence} from '../src/domain/hinoEvidenceAudit.ts';
const read=(file:string)=>readFileSync(new URL('../../'+file,import.meta.url),'utf8');
const workshop=buildHinoWorkshopReferences(new Map(HINO_WORKSHOP_REFERENCE_FILES.map(f=>[f,read('server/data/dtc-candidates/'+f)])));
const equipment=buildHinoEquipmentReferences(new Map(HINO_EQUIPMENT_FILES.map(f=>[f,read(f)])));
test('Hino source inventory separates the two views and never claims unique components or DTCs',()=>{
 const r=auditHinoEvidence(workshop,equipment);
 assert.equal(r.counts.workshop,207);assert.equal(r.counts.equipment,189);assert.equal(r.counts.viewEntries,396);
 assert.equal(r.counts.physicalSourceRows+r.counts.sharedPhysicalRows,396);
 assert.equal(r.counts.heldPhysicalRows,5);
 assert.equal(r.publicationReady,false);assert.equal(r.serviceLimit,false);assert.equal(r.fitmentVerified,false);assert.equal(r.pinoutVerified,false);
 assert.deepEqual(r,auditHinoEvidence([...workshop].reverse(),[...equipment].reverse()));
});
const w=workshop[0], e=equipment[0];
const aligned={...e,sourceFile:'server/data/dtc-candidates/'+w.sourcePackage,section:w.section,rowIndex:w.rowIndex,sourceUrl:w.sourceUrl,sourceLocator:w.sourceLocator,observation:w.observation};
test('same physical source row in two views is counted once, with exact origin retained',()=>{
 const r=auditHinoEvidence([w],[aligned]);assert.equal(r.counts.viewEntries,2);assert.equal(r.counts.physicalSourceRows,1);assert.equal(r.counts.sharedPhysicalRows,1);
});
test('conflicting payload and duplicate view identity fail closed',()=>{
 assert.throws(()=>auditHinoEvidence([w],[{...aligned,observation:{different:true}}]),/Conflicting Hino evidence/);
 assert.throws(()=>auditHinoEvidence([w,w],[]),/Duplicate Hino evidence identity/);
 assert.throws(()=>auditHinoEvidence([w,{...w,id:'other'}],[]),/Duplicate physical source row/);
});
test('same citation but different source rows are not deduplicated',()=>{
 const r=auditHinoEvidence([w],[{...aligned,rowIndex:w.rowIndex+1,observation:{different:true}}]);
 assert.equal(r.counts.physicalSourceRows,2);assert.equal(r.counts.repeatedPayloadGroups,0);assert.equal(r.counts.sharedCitationGroups,1);
});
test('identical payload in distinct files is flagged only, independently of property order',()=>{
 const r=auditHinoEvidence([w],[{...aligned,sourceFile:'other.json',observation:Object.fromEntries(Object.entries(w.observation).reverse())}]);
 assert.equal(r.counts.physicalSourceRows,2);assert.equal(r.counts.repeatedPayloadGroups,1);assert.equal(r.counts.sharedCitationGroups,1);
});
test('absent locator does not create shared citation; non-publication gates fail closed',()=>{
 const r=auditHinoEvidence([], [{...e,sourceLocator:null},{...e,id:'other',rowIndex:e.rowIndex+1,sourceLocator:null}]);
 assert.equal(r.counts.sharedCitationGroups,0);assert.equal(r.counts.physicalSourceRows,2);
 assert.throws(()=>auditHinoEvidence([{...w,publicationReady:true} as unknown as typeof w],[]),/Unsafe workshop/);
 assert.throws(()=>auditHinoEvidence([],[{...e,fitmentVerified:true} as unknown as typeof e]),/Unsafe equipment/);
});
