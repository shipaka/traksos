import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { auditLegacySources, candidateAdmission, candidateDirectory, sourceKind } from '../src/domain/techBaseLegacyInventory.ts';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const pack=(records:unknown[])=>({schema:1,origin:'test',records});
const row={protocol:'OEM',make:'TEST',ecu:'ABS',variant:'A',code:'001',
  description:'Synthetic',source:'https://example.invalid/manual',locator:'p.1',evidence:'candidate'};
const src=(path:string,data:unknown)=>({path,bytes:Buffer.from(JSON.stringify(data))});
const candidate=(name:string,records:unknown[])=>src(candidateDirectory+name+'.json',pack(records));
test('exact canonical mapping, original code and duplicates across sources survive',()=>{
  const a=candidate('a',[row,row,{...row,variant:'B'},{...row,code:'1'}]);
  const b=candidate('b',[row,{...row,protocol:'J1939',code:'000110:00'}]);
  const r=auditLegacySources([b,a]);
  assert.equal(r.summary.occurrences,6);
  assert.equal(r.summary.uniqueCandidates,4);
  assert.equal(r.summary.uniqueIdentities,4);
  assert.equal(r.summary.states.duplicate_candidate,2);
  assert.equal(r.rows[0].candidateId,inspectIntake(a.bytes.toString()).unique[0][0]);
  assert.equal(r.rows[0].canonicalId,JSON.stringify(['OEM','TEST','["ABS","A"]','001']));
  assert.equal(r.rows[5].originalCode,'000110:00');
  assert.equal(r.rows[5].identity,JSON.stringify(['J1939','TEST','ABS','A','110:0']));
  assert.equal(r.rows[4].duplicateOf,r.rows[0].occurrenceId);
  assert.equal(auditLegacySources([a,b]).inventorySha256,r.inventorySha256);
});
test('conflicts are global, never silently picked or merged across variants',()=>{
  const a=candidate('a',[row,{...row,variant:'B'}]);
  const b=candidate('b',[{...row,description:'Other'},{...row,description:'Other'}]);
  const r=auditLegacySources([a,b]);
  assert.equal(r.summary.conflictingIdentities,1);
  assert.equal(r.summary.states.conflict,3);
  assert.equal(r.summary.states.review_pending,1);
  assert.equal(r.summary.publication,'none');
});
test('invalid packages and research data keep provenance but never receive canonical IDs',()=>{
  const a=candidate('a',[row,{...row,evidence:'candidate_html_transcription'}]);
  const b=src('mini-diagnostic/docs/research-data/test.json',{schema:1,status:'research_only_not_importable',records:[row],nested:{'a/b':[1]}});
  const c={path:'mini-diagnostic/app/src/debug/assets/test.tsv',bytes:Buffer.from('REPAIR\tX\t001\nREPAIR\tX\t002\n')};
  const d={path:'mini-diagnostic/app/src/main/java/x/FaultReference.kt',bytes:Buffer.from('object FaultReference')};
  const r=auditLegacySources([a,b,c,d]);
  assert.equal(r.summary.uniqueCandidates,0);
  assert.equal(r.summary.states.invalid_package,2);
  assert.equal(r.summary.states.research_pending,4);
  assert.ok(r.rows.some(x=>x.pointer==='/nested/a~1b/0'));
  assert.ok(r.rows.every(x=>!x.candidateId&&!x.canonicalId));
  assert.equal(r.files.find(f=>f.path===d.path)?.state,'extraction_pending');
  assert.throws(()=>candidateAdmission(a),/research archive/);
  assert.throws(()=>candidateAdmission(src(candidateDirectory+'research.json',{...pack([row]),status:'research_only_not_importable'})),/Research-only/);
});
test('real repository candidate admission gate; no new malformed packages in canonical intake',()=>{
  const root=fileURLToPath(new URL('../data/dtc-candidates/',import.meta.url));
  let valid=0;
  function walk(dir:string,relative=''){
    for(const e of readdirSync(dir,{withFileTypes:true})){
      const path=join(dir,e.name),rel=relative+e.name;
      if(e.isDirectory()){walk(path,rel+'/');continue;}
      if(!e.isFile())throw Error('Unexpected non-file candidate entry: '+rel);
      const full=candidateDirectory+rel;
      assert.ok(sourceKind(full));
      const admission=candidateAdmission({path:full,bytes:readFileSync(path)});
      if(admission==='candidate')valid++;
    }
  }
  walk(root);assert.ok(valid>0);
});
test('real Gen4 and Gen5/6 Allison candidates retain separate canonical keys',()=>{
  const root=new URL('../data/dtc-candidates/',import.meta.url);
  const names=['allison-3000-4000-gen4.json','allison-3000-4000-gen5-6.json'];
  const r=auditLegacySources(names.map(name=>({path:candidateDirectory+name,bytes:readFileSync(new URL(name,root))})));
  const records=r.rows.filter(x=>x.candidateId);
  assert.ok(records.some(x=>x.path.endsWith('gen4.json')));
  const gen4=records.filter(x=>x.path.endsWith('gen4.json'));
  const gen56=new Set(records.filter(x=>x.path.endsWith('gen5-6.json')).map(x=>x.canonicalId));
  assert.ok(gen4.every(x=>!gen56.has(x.canonicalId)));
  assert.ok(gen4.every(x=>x.source&&x.locator));
});
