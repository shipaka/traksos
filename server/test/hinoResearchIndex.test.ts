import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HINO_RESEARCH_FILES,buildHinoResearchIndex,findHinoResearchEntries,summarizeHinoResearchIndex} from '../src/domain/hinoResearchIndex.ts';
const files=new Map(HINO_RESEARCH_FILES.map(file=>[file,readFileSync(new URL('../../'+file,import.meta.url),'utf8')]));
const index=buildHinoResearchIndex(files);
const find=(q:Parameters<typeof findHinoResearchEntries>[1])=>findHinoResearchEntries(index,q);
test('all 11 research packages preserve 1250 original rows and their source metadata',()=>{
 const s=summarizeHinoResearchIndex(index);
 assert.equal(s.rows,1250);assert.equal(s.withDescription,736);assert.equal(s.withoutDescription,514);assert.equal(s.held,64);
 assert.deepEqual(s.byRound.map(r=>r.rows),[233,106,129,98,115,135,78,153,76,63,64]);
 assert.equal(new Set(index.map(r=>r.id)).size,1250);
 assert.ok(index.every(r=>!r.publicationReady&&!r.fitmentVerified&&r.audience==='internal-editorial'));
 for(const r of index){const d=JSON.parse(files.get(r.packageFile)!);assert.deepEqual(r.observation,d.records[r.rowIndex]);assert.deepEqual(r.sourceMetadata,d.sources[r.sourceKey]);}
});
test('literal grouped indications and subcodes are not split or remapped',()=>{
 const a=find({code:'3:1&2',round:5,sourceKey:'C'});assert.equal(a.length,1);assert.equal(a[0].code,'3:1&2');
 assert.equal(find({code:'3:1&2',round:5,sourceKey:'T'}).length,0);
 assert.equal(find({code:'49/83',round:5,includeHeld:true}).length,1);
 assert.equal(find({code:'49',round:5,includeHeld:true}).length,0);
 assert.equal(find({code:'P0500',round:7,subcode:'51',scope:'155h/195h HV ECU'}).length,1);
 assert.equal(find({code:'P0500',round:7,subcode:'5B',scope:'155h/195h HV ECU'}).length,0);
});
test('held records are excluded by default; pointer rows never gain invented descriptions',()=>{
 assert.ok(index.filter(r=>r.kind==='held').every(r=>!find({code:r.code,round:r.round}).some(x=>x.id===r.id)));
 assert.ok(index.filter(r=>r.kind==='pointer').every(r=>r.description===null));
 assert.ok(find({code:'P0087',round:1,sourceKey:'N'}).some(r=>r.kind==='pointer'));
});
test('research namespaces and refinement provenance remain separate',()=>{
 assert.throws(()=>find({code:'P0087',sourceKey:'N'}),/requires research round/);
 assert.throws(()=>find({code:'P0087',round:12}),/Invalid Hino research round/);
 const r=find({code:'P018C',round:10,sourceKey:'U'});
 assert.ok(r.some(x=>x.observation.relationship==='refines_R9_BCU'&&x.observation.engine_reporting_code==='P141F'));
 assert.ok(r.every(x=>x.code==='P018C'));
});
test('missing files, unknown source, publication flags and duplicates fail closed',()=>{
 const file=HINO_RESEARCH_FILES[0],change=(fn:(d:any)=>void)=>{const copy=new Map(files),d=JSON.parse(copy.get(file)!);fn(d);copy.set(file,JSON.stringify(d));return copy;};
 const missing=new Map(files);missing.delete(file);assert.throws(()=>buildHinoResearchIndex(missing),/Missing Hino research file/);
 assert.throws(()=>buildHinoResearchIndex(change(d=>d.records[0].publish=true)),/publication flag/);
 assert.throws(()=>buildHinoResearchIndex(change(d=>d.records[0].source='UNKNOWN')),/source key/);
 assert.throws(()=>buildHinoResearchIndex(change(d=>d.records.push(d.records[0]))),/Duplicate Hino research/);
});
