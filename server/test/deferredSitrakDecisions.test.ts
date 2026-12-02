import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendDeferredDecision, checkLocalArtifact, inspectDeferredDecisions, type ArtifactStatus } from '../src/domain/deferredSitrakDecisions.ts';

const source=readFileSync(new URL('../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
const registry=readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url));
const emptyEvidence=readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_EVIDENCE_R6_20261202.json',import.meta.url));
const emptyJournal=JSON.parse(readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_DECISIONS_R8_20261202.json',import.meta.url),'utf8'));
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const match=():ArtifactStatus=>'hash_matches';
const missing=():ArtifactStatus=>'missing';
const fixture=()=>{
  const scope={make:'SITRAK',vehicleModel:'SYNTHETIC MODEL',ecuManufacturer:'SYNTHETIC VENDOR',ecuFamily:'SYNTHETIC FAMILY',partNumber:'TEST-001',softwareVersion:'TEST-1.0'};
  return Buffer.from(JSON.stringify({...JSON.parse(emptyEvidence.toString('utf8')),dossiers:[{
    sourceRow:608,scope,document:{issuer:'Synthetic issuer',documentId:'TEST-DOC',edition:'TEST-1',url:'https://example.invalid/manual',
      artifact:{sha256:'a'.repeat(64),locator:'test page'},access:'authorized',rights:'confirmed_for_proposed_use',rightsReference:'Synthetic permission'},
    proposed:{protocol:'J1939',code:'171:20',radix:'decimal',formatReference:'Synthetic format'},
    proposedTitleRu:'Тестовая запись',mappingExplanation:'Synthetic mapping',
    observation:{scope,artifact:{sha256:'b'.repeat(64),locator:'test frame'},identifier:{protocol:'J1939',code:'171:20',radix:'decimal'},provenance:'authorized_bench_capture'}
  }]}));
};
const request=(bytes:Buffer,overrides:Record<string,unknown>={})=>({
  sourceRow:608,action:'hold',operator:'Synthetic operator',reason:'Synthetic review',at:'2026-12-02T18:00:00Z',
  evidenceSha256:sha(bytes),expectedHeadSha256:null,...overrides
});
const inspect=(bytes=emptyEvidence,journal=emptyJournal,verify=match)=>inspectDeferredDecisions(source,registry,bytes,journal,verify);
const append=(bytes=emptyEvidence,journal=emptyJournal,req:unknown=request(bytes),verify=match)=>appendDeferredDecision(source,registry,bytes,journal,verify,req);

test('empty journal leaves all rows unpublished and no recommendation eligible',()=>{
  const r=inspect();assert.equal(r.state.length,126);assert.equal(r.publishable,0);
  assert.ok(r.state.every(x=>!x.eligibleForRecommendation&&!x.lastDecision));
});
test('checks content-addressed regular files, mismatch, missing file, symlink and directory',()=>{
  const root=mkdtempSync(join(tmpdir(),'traksos-dtc-'));
  try{
    const good=sha('example');writeFileSync(join(root,good),'example');
    assert.equal(checkLocalArtifact(root,good),'hash_matches');
    writeFileSync(join(root,good),'modified');assert.equal(checkLocalArtifact(root,good),'hash_mismatch');
    const absent='c'.repeat(64);assert.equal(checkLocalArtifact(root,absent),'missing');
    const link='d'.repeat(64);symlinkSync(join(root,good),join(root,link));
    assert.equal(checkLocalArtifact(root,link),'not_regular_or_unreadable');
    const dir='e'.repeat(64);mkdirSync(join(root,dir));assert.equal(checkLocalArtifact(root,dir),'not_regular_or_unreadable');
    assert.throws(()=>checkLocalArtifact(root,'../secret'));
  }finally{rmSync(root,{recursive:true,force:true});}
});
test('recommendation requires complete evidence and both hashes; never grants publication',()=>{
  const bytes=fixture(),req=request(bytes,{action:'recommend_staging_review'});
  assert.throws(()=>append(bytes,emptyJournal,req,missing),/blockers/);
  const j=append(bytes,emptyJournal,req);
  assert.equal(j.events.length,1);const r=inspect(bytes,j);
  assert.equal(r.state.find(x=>x.sourceRow===608)?.recommendationStillComplete,true);
  assert.equal(r.publishable,0);
  assert.equal(inspect(bytes,j,missing).state.find(x=>x.sourceRow===608)?.recommendationStillComplete,false);
});
test('changed evidence makes previous decision stale',()=>{
  const bytes=fixture(),j=append(bytes,emptyJournal,request(bytes,{action:'recommend_staging_review'}));
  const changed=Buffer.concat([bytes,Buffer.from(' ')]);
  const r=inspect(changed,j);assert.equal(r.state.find(x=>x.sourceRow===608)?.stale,true);
  assert.equal(r.state.find(x=>x.sourceRow===608)?.recommendationStillComplete,false);
});
test('blocks stale head and stale evidence before appending',()=>{
  const j=append();
  assert.throws(()=>append(emptyEvidence,j,request(emptyEvidence)),/head changed/);
  assert.throws(()=>append(emptyEvidence,emptyJournal,request(emptyEvidence,{evidenceSha256:'0'.repeat(64)})),/revision changed/);
});
test('records sequential decisions without mutating original snapshot',()=>{
  const j=append(),head=j.events[0].eventSha256;
  const next=append(emptyEvidence,j,request(emptyEvidence,{expectedHeadSha256:head,action:'request_more_evidence',at:'2026-12-02T18:01:00Z'}));
  assert.equal(j.events.length,1);assert.equal(next.events[1].previousSha256,head);
  assert.equal(inspect(emptyEvidence,next).state.find(x=>x.sourceRow===608)?.lastDecision?.action,'request_more_evidence');
});
test('detects changed journal entry and out-of-order new timestamp',()=>{
  const j=append(),bad=structuredClone(j);bad.events[0].reason='modified';
  assert.throws(()=>inspect(emptyEvidence,bad),/Broken journal chain/);
  assert.throws(()=>append(emptyEvidence,j,request(emptyEvidence,{expectedHeadSha256:j.events[0].eventSha256,at:'2026-12-01T18:00:00Z'})),/precedes/);
});
test('rejection and context actions are limited to appropriate source rows',()=>{
  assert.throws(()=>append(emptyEvidence,emptyJournal,request(emptyEvidence,{action:'reject_placeholder'})),/Not a placeholder/);
  assert.throws(()=>append(emptyEvidence,emptyJournal,request(emptyEvidence,{action:'link_as_context'})),/Not a linked cause/);
  const rows=JSON.parse(registry.toString('utf8')).rows as Array<{sourceRow:number;reason:string}>;
  const r=rows.find(x=>x.reason==='missing_identifier_placeholder')!;
  const linked=rows.find(x=>x.reason==='possible_cause_link_not_independent_dtc')!;
  assert.equal(append(emptyEvidence,emptyJournal,request(emptyEvidence,{sourceRow:r.sourceRow,action:'reject_placeholder'})).events[0].action,'reject_placeholder');
  assert.equal(append(emptyEvidence,emptyJournal,request(emptyEvidence,{sourceRow:linked.sourceRow,action:'link_as_context'})).events[0].action,'link_as_context');
});
