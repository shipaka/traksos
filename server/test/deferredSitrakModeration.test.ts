import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { appendDeferredDecision, type ArtifactStatus } from '../src/domain/deferredSitrakDecisions.ts';
import { buildDeferredModeration, inspectDeferredModerationResponse, type ModerationInputs } from '../src/domain/deferredSitrakModeration.ts';

const source=readFileSync(new URL('../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
const registry=readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url));
const emptyEvidence=readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_EVIDENCE_R6_20261202.json',import.meta.url));
const emptyJournal=JSON.parse(readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_DECISIONS_R8_20261202.json',import.meta.url),'utf8'));
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const match=():ArtifactStatus=>'hash_matches';
const json=(v:unknown)=>Buffer.from(JSON.stringify(v));
const snapshot=()=>({schema:'traksos.dtc.operator-snapshot.v1',capturedAt:'2026-12-02T17:00:00Z',canonical:[],staging:[]});
function fixture():ModerationInputs {
  const scope={make:'SITRAK',vehicleModel:'SYNTHETIC MODEL',ecuManufacturer:'SYNTHETIC VENDOR',ecuFamily:'SYNTHETIC FAMILY',partNumber:'TEST-001',softwareVersion:'TEST-1.0'};
  const evidence=json({...JSON.parse(emptyEvidence.toString('utf8')),dossiers:[{
    sourceRow:608,scope,document:{issuer:'Synthetic issuer',documentId:'TEST-DOC',edition:'TEST-1',url:'https://example.invalid/manual',
      artifact:{sha256:'a'.repeat(64),locator:'test page'},access:'authorized',rights:'confirmed_for_proposed_use',rightsReference:'Synthetic permission'},
    proposed:{protocol:'J1939',code:'171:20',radix:'decimal',formatReference:'Synthetic format'},
    proposedTitleRu:'Тестовая запись',mappingExplanation:'Synthetic mapping',
    observation:{scope,artifact:{sha256:'b'.repeat(64),locator:'test frame'},identifier:{protocol:'J1939',code:'171:20',radix:'decimal'},provenance:'authorized_bench_capture'}
  }]});
  const journal=appendDeferredDecision(source,registry,evidence,emptyJournal,match,{
    sourceRow:608,action:'recommend_staging_review',operator:'Synthetic operator',reason:'Synthetic review',
    at:'2026-12-02T18:00:00Z',evidenceSha256:sha(evidence),expectedHeadSha256:null
  });
  return {source,registry,evidence,journal:json(journal),snapshot:json(snapshot()),verify:match,asOf:'2026-12-02T19:00:00Z'};
}
function response(input:ModerationInputs){
  const packet=buildDeferredModeration(input).packets[0];
  assert.ok(packet);
  return {packetSha256:packet.packetSha256,moderator:'Synthetic independent moderator',reviewedAt:'2026-12-02T18:30:00Z',
    decision:'recommend_manual_staging',technicalBasis:'Synthetic review only',rightsBasis:'Synthetic rights check',
    catalogDisposition:'no_match_in_snapshot',catalogBasis:'No synthetic match',
    checks:{documentReviewed:true,observationReviewed:true,scopeReviewed:true,reuseRightsReviewed:true}};
}
test('empty evidence and decision ledgers produce no packets for the 126 rows',()=>{
  const input={...fixture(),evidence:emptyEvidence,journal:json(emptyJournal)};
  const r=buildDeferredModeration(input);
  assert.equal(r.total,126);assert.equal(r.held.length,126);assert.equal(r.packets.length,0);assert.equal(r.importable,0);assert.equal(r.publishable,0);
});
test('complete current recommendation produces a stable packet with no import permission',()=>{
  const input=fixture(),r=buildDeferredModeration(input);
  assert.equal(r.packets.length,1);assert.equal(r.held.length,125);
  assert.equal(r.packets[0].sourceRow,608);assert.equal(r.packets[0].publicationAllowed,false);assert.equal(r.packets[0].importAllowed,false);
  assert.equal(r.packets[0].packetSha256,buildDeferredModeration({...input,asOf:'2026-12-02T19:01:00Z'}).packets[0].packetSha256);
});
test('stale or future snapshots prevent packets',()=>{
  const input=fixture();
  const stale=buildDeferredModeration({...input,asOf:'2026-12-04T19:00:00Z'});
  assert.equal(stale.snapshotStatus,'stale');assert.equal(stale.packets.length,0);
  const future=buildDeferredModeration({...input,asOf:'2026-12-02T16:00:00Z'});
  assert.equal(future.snapshotStatus,'future');assert.equal(future.packets.length,0);
});
test('changed artifact or evidence prevents old packets',()=>{
  const input=fixture(),r=response(input);
  assert.throws(()=>inspectDeferredModerationResponse({...input,verify:()=> 'hash_mismatch'},r),/no longer current/);
  assert.throws(()=>inspectDeferredModerationResponse({...input,evidence:Buffer.concat([input.evidence,Buffer.from(' ')])},r),/no longer current/);
});
test('changing snapshot bytes invalidates a previous response',()=>{
  const input=fixture(),r=response(input);
  assert.throws(()=>inspectDeferredModerationResponse({...input,snapshot:Buffer.concat([input.snapshot,Buffer.from(' ')])},r),/no longer current/);
});
test('valid independent response only recommends manual staging review',()=>{
  const input=fixture(),r=inspectDeferredModerationResponse(input,response(input));
  assert.equal(r.status,'manual_staging_review_recommended');assert.equal(r.publicationAllowed,false);assert.equal(r.importAllowed,false);
});
test('same self-declared moderator, incomplete checklist and invalid time block recommendation',()=>{
  const input=fixture(),r=response(input);
  const result=inspectDeferredModerationResponse(input,{...r,moderator:'synthetic operator',reviewedAt:'2026-12-02T17:30:00Z',
    checks:{...r.checks,scopeReviewed:false}});
  assert.equal(result.status,'hold');
  for(const key of ['independent_moderator_required','incomplete_manual_checks','invalid_review_time'])assert.ok(result.blockers.includes(key));
});
test('existing code match requires separate reconciliation even with completed checklist',()=>{
  const input=fixture();
  input.snapshot=json({...snapshot(),canonical:[{protocol:'J1939',make:'OTHER',ecu:'TEST',code:'171:20',title_ru:null,review_state:'unverified'}]});
  const r=inspectDeferredModerationResponse(input,response(input));
  assert.equal(r.status,'hold');assert.ok(r.blockers.includes('catalog_match_needs_separate_reconciliation'));
});
test('moderator can request more evidence without granting import or publication',()=>{
  const input=fixture(),r=response(input);
  const result=inspectDeferredModerationResponse(input,{...r,decision:'request_more_evidence',catalogDisposition:'not_reviewed',checks:{...r.checks,documentReviewed:false}});
  assert.equal(result.status,'request_more_evidence');assert.equal(result.importAllowed,false);assert.equal(result.publicationAllowed,false);
});
