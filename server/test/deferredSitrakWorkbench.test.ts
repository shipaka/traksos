import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDeferredSitrakWorkbench, deferredSitrakDraftForm } from '../src/domain/deferredSitrakWorkbench.ts';

const source=readFileSync(new URL('../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
const registry=readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url));
const base=JSON.parse(readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_EVIDENCE_R6_20261202.json',import.meta.url),'utf8'));
const rows=JSON.parse(registry.toString('utf8')).rows as Array<{sourceRow:number;reason:string;priorJournalFinding?:string}>;
const fixture=()=>({
  sourceRow:608,
  scope:{make:'SITRAK',vehicleModel:'SYNTHETIC MODEL',ecuManufacturer:'SYNTHETIC VENDOR',ecuFamily:'SYNTHETIC FAMILY',partNumber:'TEST-001',softwareVersion:'TEST-1.0'},
  document:{issuer:'Synthetic issuer',documentId:'TEST-DOC',edition:'TEST-1',url:'https://example.invalid/manual',
    artifact:{sha256:'a'.repeat(64),locator:'test page 1'},access:'unconfirmed',rights:'unconfirmed'},
  proposed:{protocol:'J1939',code:'00171:20',radix:'decimal',formatReference:'Synthetic reference'},
  proposedTitleRu:'Тестовая запись',mappingExplanation:'Synthetic mapping for structural test only'
});
const snapshot=()=>({schema:'traksos.dtc.operator-snapshot.v1',capturedAt:'2026-12-02T00:00:00Z',
  canonical:[
    {protocol:'J1939',make:'SITRAK',ecu:'TEST',code:'171:20',title_ru:'Тест',review_state:'approved'},
    {protocol:'J1939',make:'OTHER',ecu:'TEST',code:'00171:20',title_ru:null,review_state:'unverified'},
    {protocol:'OEM',make:'SITRAK',ecu:'TEST',code:'171:20',title_ru:null,review_state:'unverified'}
  ],
  staging:[{id:'synthetic-id',protocol:'J1939',make:'SITRAK',ecu:'TEST',variant:'TEST',code:'171:20',review_state:'rejected'}]
});
const work=(dossiers:unknown[]=[],snap?:unknown)=>buildDeferredSitrakWorkbench(source,registry,{...base,dossiers},snap);
const proposal=(d:unknown,snap?:unknown)=>work([d],snap).workItems.find(x=>x.sourceRow===608)!.proposals[0];

test('queue preserves every source row and separates linked causes and placeholder',()=>{
  const r=work();assert.equal(r.total,126);assert.equal(r.publishable,0);
  assert.equal(r.workItems.filter(x=>x.kind==='linked_cause_review').length,39);
  assert.equal(r.workItems.filter(x=>x.kind==='rejection_review').length,1);
  assert.equal(r.workItems.filter(x=>x.kind==='evidence_review').length,86);
  assert.ok(r.workItems.every(x=>!x.publicationAllowed));
});
test('does not search raw unresolved identifiers or treat missing snapshot as no matches',()=>{
  assert.ok(work([],snapshot()).workItems.every(x=>x.proposals.length===0));
  assert.equal(proposal(fixture()).comparison,'snapshot_not_supplied');
});
test('normalized matches remain separate by make and protocol, including rejected staging history',()=>{
  const r=proposal(fixture(),snapshot());assert.equal(r.comparison,'matches_require_review');
  assert.equal(r.canonicalMatches.length,2);
  assert.deepEqual(r.canonicalMatches.map(x=>x.makeRelation),['same_make','other_or_generic_make']);
  assert.equal(r.stagingMatches[0].review_state,'rejected');
  assert.ok(r.blockers.length>0);
});
test('no match means only no match in supplied snapshot',()=>{
  const s=snapshot();s.canonical=[];s.staging=[];
  assert.equal(proposal(fixture(),s).comparison,'no_matches_in_supplied_snapshot');
});
test('unsupported format or radix is not compared',()=>{
  const d=fixture();d.proposed.radix='hex';assert.equal(proposal(d,snapshot()).comparison,'unsupported_identifier');
  const e=fixture();e.proposed.code='171:52';assert.equal(proposal(e,snapshot()).comparison,'unsupported_identifier');
});
test('blank draft cannot masquerade as an evidence dossier and does not invent a code',()=>{
  const d=deferredSitrakDraftForm(source,registry,base,608);
  assert.equal(d.draft.proposed.code,'');assert.equal(d.draft.scope.partNumber,'');
  assert.equal(d.draft.document.rights,'unconfirmed');assert.throws(()=>work([d.draft]));
});
test('draft includes a conflict resolution form when prior conflict is reported',()=>{
  const row=rows.find(x=>x.priorJournalFinding==='spn_conflict_reported')!;
  assert.ok(deferredSitrakDraftForm(source,registry,base,row.sourceRow).draft.conflictResolution);
});
test('refuses standalone DTC drafts for placeholder, linked causes and unknown rows',()=>{
  for(const reason of ['missing_identifier_placeholder','possible_cause_link_not_independent_dtc']){
    const row=rows.find(x=>x.reason===reason)!;
    assert.throws(()=>deferredSitrakDraftForm(source,registry,base,row.sourceRow),/not an independent/);
  }
  assert.throws(()=>deferredSitrakDraftForm(source,registry,base,999999),/Unknown source row/);
});
