import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HINO_WORKSHOP_REFERENCE_FILES,buildHinoWorkshopReferences,findHinoWorkshopReferences,summarizeHinoWorkshopReferences} from '../src/domain/hinoWorkshopReferences.ts';
const files=new Map(HINO_WORKSHOP_REFERENCE_FILES.map(file=>[file,readFileSync(new URL('../data/dtc-candidates/'+file,import.meta.url),'utf8')]));
const index=buildHinoWorkshopReferences(files);
const query=(ecu:string,variant:string,code?:string,includeHeld=false)=>findHinoWorkshopReferences(index,{ecu,variant,code,includeHeld});
test('all 207 observations are traceable, read-only, and never service limits or published DTCs',()=>{
 assert.equal(HINO_WORKSHOP_REFERENCE_FILES.length,10);
 assert.deepEqual(summarizeHinoWorkshopReferences(index).categories,{'measurement':90,'monitor-trigger':46,'monitor-context':10,'field-context':38,'bulletin-context':23});
 assert.equal(index.length,207);assert.equal(new Set(index.map(r=>r.id)).size,207);
 assert.ok(index.every(r=>!r.publicationReady&&!r.serviceLimit&&r.audience==='internal-editorial'));
 for(const r of index){
  const original=JSON.parse(files.get(r.sourcePackage)!)[r.section][r.rowIndex];
  assert.deepEqual(r.observation,original);assert.equal(r.sourceUrl,original.source);assert.equal(r.sourceLocator,original.locator);
  for(const l of r.links)if(l.candidate){
   const c=l.candidate;assert.equal(c.variant,r.variant);assert.equal(c.code,l.code);if(r.ecu!==null)assert.equal(c.ecu,r.ecu);
   const rows=JSON.parse(files.get(c.sourcePackage)!).records;
   assert.equal(rows.filter((x:any)=>x.code===c.code&&x.variant.toUpperCase()===c.variant&&x.ecu.toUpperCase()===c.ecu&&x.source===r.sourceUrl).length,1);
  }
 }
 assert.ok(index.filter(r=>r.category==='bulletin-context').every(r=>r.links.every(l=>l.candidate===null)));
 assert.ok(index.filter(r=>r.sourcePackage==='hino-oem-monitor-scr-20261207.json').every(r=>r.links.every(l=>l.candidate===null)));
});
test('scope-specific historical measurements and monitor references do not bleed across ECU generations',()=>{
 const n04=index.find(r=>r.observation.id==='hino-n04c-tf-iat-fast')!;
 const e13=index.find(r=>r.observation.id==='hino-e13c-phase-supply')!;
 assert.ok(n04.links.some(l=>l.status==='unique-source-row-ecu-unspecified'&&l.code==='P0097'));
 assert.ok(query('ENGINE DENSO CRS REFERENCE',n04.variant,'P0097').some(r=>r.id===n04.id));
 assert.ok(!query('ENGINE DENSO CRS REFERENCE',e13.variant,'P0097').some(r=>r.id===n04.id));
 assert.ok(query('ENGINE DENSO CRS REFERENCE',e13.variant,'P0340').some(r=>r.id===e13.id));
 assert.equal(query('ENGINE DENSO CRS REFERENCE','J08E 2010 NA / DENSO 00400041EB','P0097').length,0);
 const old=index.find(r=>r.sourcePackage==='hino-oem-monitor-scr-20261207.json'&&r.codes.includes('P1427'))!;
 assert.equal(old.category,'monitor-trigger');assert.equal(old.serviceLimit,false);
 assert.equal(query('ENGINE ECU',old.variant,'P1427').length,1);
 assert.equal(query('BURNER ECU',old.variant,'P1427').length,0);
});
test('held references are excluded by default and cannot attach to candidate rows',()=>{
 assert.equal(index.filter(r=>r.reviewStatus==='held').length,5);
 const h=index.find(r=>r.observation.id==='hino-r7-s1-harness')!;
 assert.equal(h.reviewStatus,'held');assert.equal(h.links[0].status,'held');assert.equal(h.links[0].candidate,null);
 assert.ok(!query(h.ecu!,h.variant,'P0753').some(r=>r.id===h.id));
 assert.ok(query(h.ecu!,h.variant,'P0753',true).some(r=>r.id===h.id));
 const conflicted=index.find(r=>r.observation.id==='cmp-600-power')!;
 assert.equal(conflicted.reviewStatus,'held');assert.ok(conflicted.links.every(l=>l.status==='held'&&l.candidate===null));
 assert.ok(!findHinoWorkshopReferences(index,{variant:conflicted.variant}).some(r=>r.id===conflicted.id));
 assert.ok(findHinoWorkshopReferences(index,{variant:conflicted.variant,includeHeld:true}).some(r=>r.id===conflicted.id));
});
test('no links for missing, ambiguous or different-source DTC; non-allowlisted files ignored',()=>{
 const file='hino-n04c-e13c-20261207.json',doc=JSON.parse(files.get(file)!);
 const r=doc.records.find((x:any)=>x.code==='P0097'&&x.variant.startsWith('N04C-TF'));
 assert.ok(r);
 const changed=new Map(files);changed.set(file,JSON.stringify({...doc,records:[...doc.records,r]}));
 const dup=buildHinoWorkshopReferences(changed).find(x=>x.observation.id==='hino-n04c-tf-iat-fast')!;
 assert.equal(dup.links.find(l=>l.code==='P0097')?.status,'ambiguous');
 changed.set(file,JSON.stringify({...doc,records:doc.records.map((x:any)=>x===r?{...x,source:'https://example.invalid/another-source'}:x)}));
 const wrong=buildHinoWorkshopReferences(changed).find(x=>x.observation.id==='hino-n04c-tf-iat-fast')!;
 assert.equal(wrong.links.find(l=>l.code==='P0097')?.status,'unresolved');
 changed.set('untrusted.json','not-json');assert.equal(buildHinoWorkshopReferences(changed).length,207);
 changed.delete(file);assert.throws(()=>buildHinoWorkshopReferences(changed),/Missing Hino evidence file/);
});
