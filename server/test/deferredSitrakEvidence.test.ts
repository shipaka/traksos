import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectDeferredSitrakEvidence } from '../src/domain/deferredSitrakEvidence.ts';

const source=readFileSync(new URL('../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
const registry=readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url));
const base=JSON.parse(readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_EVIDENCE_R6_20261202.json',import.meta.url),'utf8'));
// Synthetic fixtures only; none of these identifiers, scopes or rights statements are production evidence.
const fixture=()=>({
  sourceRow:608,
  scope:{make:'SITRAK',vehicleModel:'SYNTHETIC MODEL',ecuManufacturer:'SYNTHETIC VENDOR',ecuFamily:'SYNTHETIC FAMILY',partNumber:'TEST-001',softwareVersion:'TEST-1.0'},
  document:{issuer:'Synthetic issuer',documentId:'TEST-DOC',edition:'TEST-1',url:'https://example.invalid/manual',
    artifact:{sha256:'a'.repeat(64),locator:'test page 1'},access:'authorized',rights:'confirmed_for_proposed_use',rightsReference:'Synthetic permission reference'},
  proposed:{protocol:'J1939',code:'171:20',radix:'decimal',formatReference:'Synthetic reference'},
  proposedTitleRu:'Тестовая запись, не для публикации',
  observation:{scope:{make:'SITRAK',vehicleModel:'SYNTHETIC MODEL',ecuManufacturer:'SYNTHETIC VENDOR',ecuFamily:'SYNTHETIC FAMILY',partNumber:'TEST-001',softwareVersion:'TEST-1.0'},
    artifact:{sha256:'b'.repeat(64),locator:'test frame 1'},identifier:{protocol:'J1939',code:'171:20',radix:'decimal'},provenance:'authorized_bench_capture'},
  mappingExplanation:'Synthetic mapping for structural test only'
});
const inspect=(...dossiers:unknown[])=>inspectDeferredSitrakEvidence(source,registry,{...base,dossiers});

test('empty ledger makes all 126 rows visible as missing evidence',()=>{
  const r=inspect();assert.equal(r.totalDeferredRows,126);assert.equal(r.missingEvidenceRows.length,126);assert.equal(r.publishable,0);
});
test('structural completeness does not grant publication',()=>{
  const r=inspect(fixture());assert.equal(r.structurallyCompleteForManualReview,1);assert.equal(r.entries[0].status,'manual_review_required');assert.equal(r.publishable,0);
});
test('rejects unknown source rows, altered registry reference, and wildcard scope',()=>{
  assert.throws(()=>inspect({...fixture(),sourceRow:999999}));
  assert.throws(()=>inspectDeferredSitrakEvidence(source,registry,{...base,registryBlobSha:'0'.repeat(40)}),/blob mismatch/);
  const x=fixture();x.scope.softwareVersion='*';assert.throws(()=>inspect(x));
});
test('rejects invalid FMI and unconfirmed OEM grammar from completeness',()=>{
  const x=fixture();x.proposed.code='171:52';assert.ok(inspect(x).entries[0].blockers.includes('identifier_format_requires_manual_review'));
  const y=fixture();y.proposed.protocol='OEM';assert.ok(inspect(y).entries[0].blockers.includes('identifier_format_requires_manual_review'));
});
test('requires rights, observation and exact observation scope',()=>{
  const x=fixture();x.document.rights='unconfirmed';x.observation.scope.softwareVersion='TEST-2.0';
  const r=inspect(x).entries[0];assert.ok(r.blockers.includes('reuse_rights_unconfirmed'));assert.ok(r.blockers.includes('observation_scope_mismatch'));
  const {observation,...y}=fixture();assert.ok(inspect(y).entries[0].blockers.includes('missing_vehicle_or_bench_observation'));
});
test('requires matching observed code',()=>{
  const x=fixture();x.observation.identifier.code='171:21';assert.ok(inspect(x).entries[0].blockers.includes('observed_identifier_mismatch'));
});
test('does not promote placeholders or linked cause rows',()=>{
  const rows=JSON.parse(registry.toString('utf8')).rows as Array<{sourceRow:number;reason:string}>;
  const a=rows.find(x=>x.reason==='missing_identifier_placeholder')!;
  const b=rows.find(x=>x.reason==='possible_cause_link_not_independent_dtc')!;
  assert.ok(inspect({...fixture(),sourceRow:a.sourceRow}).entries[0].blockers.includes('placeholder_not_a_dtc'));
  assert.ok(inspect({...fixture(),sourceRow:b.sourceRow}).entries[0].blockers.includes('linked_cause_not_independent_dtc'));
});
test('requires explicit reconciliation for a previously reported SPN conflict',()=>{
  const row=JSON.parse(registry.toString('utf8')).rows.find((x:{priorJournalFinding?:string})=>x.priorJournalFinding==='spn_conflict_reported');
  const x={...fixture(),sourceRow:row.sourceRow};assert.ok(inspect(x).entries[0].blockers.includes('prior_spn_conflict_unresolved'));
});
test('flags duplicate normalized proposals and multiple dossiers for one row',()=>{
  const a=fixture(),b=fixture();b.proposed.code='00171:20';
  const r=inspect(a,b);assert.equal(r.structurallyCompleteForManualReview,0);
  assert.ok(r.entries.every(e=>e.blockers.includes('duplicate_or_conflicting_proposal')&&e.blockers.includes('multiple_proposals_for_source_row')));
});
