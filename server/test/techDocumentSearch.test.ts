import assert from 'node:assert/strict';
import test from 'node:test';
import {searchTechDocuments,type DocumentQuery} from '../src/domain/techDocumentSearch.ts';
import {TECHBASE_CATALOG,techBaseForRoles} from '../src/domain/techbase.ts';
const driver=['client'],master=['master'];
const find=(roles:string[],q:DocumentQuery,id:string)=>searchTechDocuments(roles,q).records.find(r=>r.id===id);
test('existing role-filtered catalog is the only source; driver cannot search professional section',()=>{
  assert.throws(()=>searchTechDocuments(driver,{audience:'master',words:'EBS'}),/document_audience_forbidden/);
  const a=searchTechDocuments(driver,{audience:'driver',words:'Scania'});
  const allowed=new Set(techBaseForRoles(driver,'driver').map(d=>d.id));
  assert.ok(a.total>0);assert.ok(a.records.every(r=>allowed.has(r.id)));
});
test('exact model name, no prefix or substring-based compatibility',()=>{
  const base={audience:'driver' as const,words:'Renault Premium'};
  const a=find(driver,{...base,vehicle:{kind:'truck',make:'Renault',model:'Premium',year:2010}},'renault-premium-book');
  assert.equal(a?.match,'candidate');assert.equal(a?.vinCompatibility,'unknown');
  assert.equal(find(driver,{...base,vehicle:{kind:'truck',make:'Renault',model:'Pre',year:2010}},'renault-premium-book'),undefined);
});
test('known incompatible year excludes the newer Renault portal',()=>{
  const base={audience:'driver' as const,words:'Renault Driver Guide'};
  assert.equal(find(driver,{...base,vehicle:{kind:'truck',make:'Renault',model:'T',year:2010}},'renault-driver-new'),undefined);
  const a=find(driver,{...base,vehicle:{kind:'truck',make:'Renault',model:'T',year:2024}},'renault-driver-new');
  assert.equal(a?.match,'unknown');assert.ok(a?.reasons.includes('vin_requires_oem'));
});
test('model-specific component reference is not proof of installed ECU',()=>{
  const base={audience:'master' as const,words:'Haldex Gen3'};
  const a=find(master,{...base,component:{make:'Haldex',model:'EB+ Gen3'}},'haldex-gen3-install-pdf');
  assert.equal(a?.match,'candidate');assert.equal(a?.ecuCompatibility,'unknown');
  assert.equal(find(master,{...base,component:{make:'Haldex',model:'Gen3'}},'haldex-gen3-install-pdf'),undefined);
  assert.equal(find(master,base,'haldex-gen3-install-pdf')?.match,'unknown');
});
test('review date and access are not document revision or redistribution license',()=>{
  const r=find(driver,{audience:'driver',words:'Volvo Driver Guide'},'volvo-driver');
  const source=TECHBASE_CATALOG.find(x=>x.id==='volvo-driver')!;
  assert.ok(r);assert.equal(r.reviewedOn,source.reviewedOn);
  assert.equal(r.source,source.source);assert.equal(r.access,source.access);
  assert.equal(r.license,null);assert.equal(r.documentRevision,null);
  assert.equal(r.link,source.url);assert.equal(r.vinCompatibility,'unknown');
});
test('multiword matching, system and exact component unit filters',()=>{
  const q={audience:'master' as const,system:'EBS / ABS',unit:'EB+ Gen3',words:'Gen3 Haldex'};
  assert.ok(find(master,q,'haldex-gen3-install-pdf'));
  assert.equal(find(master,{...q,unit:'Gen3'},'haldex-gen3-install-pdf'),undefined);
  assert.equal(find(master,{...q,words:'Gen3 impossible-nonsense'},'haldex-gen3-install-pdf'),undefined);
});
test('invalid input rejected; pages bounded and unknown coverage explicit',()=>{
  for(const q of [{audience:'driver'},{audience:'driver',words:' '},{audience:'driver',words:'x',page:0},
    {audience:'driver',vehicle:{kind:'truck',make:'Volvo',model:'FH',year:3000}}])
    assert.throws(()=>searchTechDocuments(driver,q as DocumentQuery));
  const result=searchTechDocuments(master,{audience:'master',words:'EBS'});
  assert.equal(result.coverage,'curated_catalog_only');assert.ok(result.records.length<=30);
  assert.equal(result.hasMore,result.total>30);
});
