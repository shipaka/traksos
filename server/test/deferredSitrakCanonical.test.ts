import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db, Queryable } from '../src/db/index.ts';
import { appendDeferredDecision, type ArtifactStatus } from '../src/domain/deferredSitrakDecisions.ts';
import { buildDeferredModeration, type ModerationInputs } from '../src/domain/deferredSitrakModeration.ts';
import { handoffAuthorizationBytes, prepareDeferredHandoff } from '../src/domain/deferredSitrakHandoff.ts';

const source=readFileSync(new URL('../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
const registry=readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url));
const evidenceTemplate=JSON.parse(readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_EVIDENCE_R6_20261202.json',import.meta.url),'utf8'));
const emptyJournal=JSON.parse(readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_DECISIONS_R8_20261202.json',import.meta.url),'utf8'));
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const json=(v:unknown)=>Buffer.from(JSON.stringify(v));
const match=():ArtifactStatus=>'hash_matches';
function fixture(){
  const scope={make:'SITRAK',vehicleModel:'SYNTHETIC MODEL',ecuManufacturer:'SYNTHETIC VENDOR',ecuFamily:'SYNTHETIC FAMILY',partNumber:'TEST-001',softwareVersion:'TEST-1.0'};
  const evidence=json({...evidenceTemplate,dossiers:[{sourceRow:608,scope,
    document:{issuer:'Synthetic issuer',documentId:'TEST-DOC',edition:'TEST-1',url:'https://example.invalid/manual',
      artifact:{sha256:'a'.repeat(64),locator:'test page'},access:'authorized',rights:'confirmed_for_proposed_use',rightsReference:'Synthetic permission'},
    proposed:{protocol:'J1939',code:'171:20',radix:'decimal',formatReference:'Synthetic format'},
    proposedTitleRu:'Тестовая запись',mappingExplanation:'Synthetic mapping',
    observation:{scope,artifact:{sha256:'b'.repeat(64),locator:'test frame'},identifier:{protocol:'J1939',code:'171:20',radix:'decimal'},provenance:'authorized_bench_capture'}}]});
  const journal=appendDeferredDecision(source,registry,evidence,emptyJournal,match,{
    sourceRow:608,action:'recommend_staging_review',operator:'Synthetic operator',reason:'Synthetic review',
    at:'2026-12-02T18:00:00Z',evidenceSha256:sha(evidence),expectedHeadSha256:null});
  const input:ModerationInputs={source,registry,evidence,journal:json(journal),
    snapshot:json({schema:'traksos.dtc.operator-snapshot.v1',capturedAt:'2026-12-02T17:00:00Z',canonical:[],staging:[]}),verify:match,asOf:'2026-12-02T19:00:00Z'};
  const packet=buildDeferredModeration(input).packets[0];
  const response=json({packetSha256:packet.packetSha256,moderator:'Synthetic moderator',reviewedAt:'2026-12-02T18:30:00Z',
    decision:'recommend_manual_staging',technicalBasis:'Synthetic review',rightsBasis:'Synthetic rights',
    catalogDisposition:'no_match_in_snapshot',catalogBasis:'Synthetic check',
    checks:{documentReviewed:true,observationReviewed:true,scopeReviewed:true,reuseRightsReviewed:true}});
  const keys=generateKeyPairSync('ed25519');
  const policy={database:'traksos_staging',role:'dtc_handoff',publicKeyPem:keys.publicKey.export({format:'pem',type:'spki'}).toString()};
  const body={schema:'traksos.dtc.staging-handoff-authorization.v1' as const,packetSha256:packet.packetSha256,responseSha256:sha(response),
    database:policy.database,role:policy.role,issuedAt:'2026-12-02T18:40:00Z',expiresAt:'2026-12-02T20:00:00Z',action:'insert_quarantined_handoff' as const};
  const auth={...body,signature:sign(null,handoffAuthorizationBytes(body),keys.privateKey).toString('base64')};
  return {input,response,policy,auth,packet};
}

import { planScopedStaging, prepareScopedStaging, insertScopedStaging, scopedStagingAuthorizationBytes, DEFERRED_STAGING_ORIGIN } from '../src/domain/deferredSitrakScopedStaging.ts';
import { reviewCandidate } from '../src/domain/sharedDtcReview.ts';
import { stageIntake } from '../src/domain/sharedDtcIntake.ts';
function scopedFixture(){
  const f=fixture(),keys=generateKeyPairSync('ed25519');
  const policy={...f.policy,stagingPublicKeyPem:keys.publicKey.export({format:'pem',type:'spki'}).toString()};
  const plan=planScopedStaging(f.input,f.response,f.auth,policy);
  const body={schema:'traksos.dtc.scoped-staging-authorization.v1' as const,action:'insert_scoped_pending_candidate' as const,
    packetSha256:plan.packetSha256,handoffAuthorizationSha256:plan.handoffAuthorizationSha256,candidateId:plan.candidateId,
    database:policy.database,role:policy.role,issuedAt:'2026-12-02T18:50:00Z',expiresAt:'2026-12-02T19:50:00Z'};
  const signed={...body,signature:sign(null,scopedStagingAuthorizationBytes(body),keys.privateKey).toString('base64')};
  return {...f,policy,plan,signed};
}

import { prepareScopedCanonical,acceptScopedCanonical,scopedCanonicalAuthorizationBytes } from '../src/domain/deferredSitrakCanonical.ts';
import { publishedDtc,dtcRevision,buildDriverDtcSnapshot,type PublishedDtc } from '../src/domain/sharedDtcCatalog.ts';
function canonicalFixture(){
  const f=scopedFixture(),p=prepareScopedStaging(f.input,f.response,f.auth,f.signed,f.policy);
  const keys=generateKeyPairSync('ed25519');
  const policy={...f.policy,canonicalPublicKeyPem:keys.publicKey.export({format:'pem',type:'spki'}).toString()};
  const body={schema:'traksos.dtc.scoped-canonical-authorization.v1' as const,action:'accept_unverified_scoped_candidate' as const,
    candidateId:p.candidateId,packetSha256:p.handoff.packetSha256,scopedAuthorizationSha256:p.authorizationSha256,
    database:policy.database,role:policy.role,titleEn:'Synthetic title',sourceLicense:'Synthetic license',
    reviewer:'Synthetic third reviewer',reason:'Synthetic review',issuedAt:'2026-12-02T18:58:00Z',expiresAt:'2026-12-02T19:40:00Z'};
  const canonical={...body,signature:sign(null,scopedCanonicalAuthorizationBytes(body),keys.privateKey).toString('base64')};
  return {...f,p,policy,canonical};
}
function prepare(f:ReturnType<typeof canonicalFixture>){
  return prepareScopedCanonical(f.input,f.response,f.auth,f.signed,f.canonical,f.policy);
}
function fakeCanonical(f:ReturnType<typeof canonicalFixture>,opts:{changed?:boolean;missingLink?:boolean;collision?:boolean;replay?:boolean}={}){
  const p=prepare(f),s=p.staging,h=s.handoff,c=s.candidate,queries:string[]=[];
  const pending={id:s.candidateId,protocol:c.protocol,make:c.make,ecu:c.ecu,variant:c.variant,code:c.code,description:opts.changed?'changed':c.description,
      source_url:c.source,source_locator:c.locator,input_evidence:'candidate',origin:DEFERRED_STAGING_ORIGIN,first_batch_sha256:s.batchSha256,review_state:'pending'};
  const link={candidate_id:s.candidateId,packet_sha256:h.packetSha256,scope_json:JSON.stringify(h.scope),scope_sha256:h.scopeSha256,authorization_sha256:s.authorizationSha256,linked_at:'2026-12-02T18:55:00Z'};
  const inbox={packet_sha256:h.packetSha256,response_sha256:h.responseSha256,registry_sha256:h.registrySha256,source_row:h.sourceRow,
      evidence_sha256:h.evidenceSha256,catalog_snapshot_sha256:h.catalogSnapshotSha256,protocol:h.protocol,code:h.code,scope_json:JSON.stringify(h.scope),
      scope_sha256:h.scopeSha256,operator_name:h.operator,moderator_name:h.moderator,authorization_sha256:h.authorizationSha256,authorized_database:h.database,authorized_role:h.role};
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{
      queries.push(sql);
      if(opts.collision&&sql.startsWith('select protocol,code from diagnostic_codes '))return [{protocol:'J1939',code:'00171:20'}] as T[];
      if(sql.startsWith('insert into diagnostic_codes('))return [{code:c.code}] as T[];
      if(sql.startsWith('insert into diagnostic_code_applicability('))return [{id:p.content.applicability[0].id}] as T[];
      if(sql.startsWith('insert into diagnostic_deferred_canonical_links('))return [{candidate_id:s.candidateId}] as T[];
      if(sql.startsWith('update diagnostic_code_candidates'))return [{id:s.candidateId}] as T[];
      return [];
    },
    async one<T>(sql:string):Promise<T|null>{
      queries.push(sql);
      if(sql.includes('current_database'))return {database:h.database,role:h.role} as T;
      if(sql.startsWith('select * from diagnostic_code_candidates'))return pending as T;
      if(sql.startsWith('select * from diagnostic_deferred_staging_links'))return opts.missingLink?null:link as T;
      if(sql.startsWith('select * from diagnostic_deferred_handoffs'))return inbox as T;
      if(sql.startsWith('select candidate_id'))return opts.replay?{candidate_id:s.candidateId} as T:null;
      if(sql.includes('clock_timestamp'))return {now:'2026-12-02T19:00:00Z'} as T;
      return null;
    }
  };
  const db:Db={...q,driver:'pg',tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {db,queries};
}
test('canonical acceptance retains exact scope, does not infer dates and remains unverified',async()=>{
  const f=canonicalFixture(),p=prepare(f),{db,queries}=fakeCanonical(f);
  assert.equal(p.content.review_state,'unverified');
  assert.equal(p.content.applicability[0].vehicle_model,p.staging.handoff.scope.vehicleModel);
  assert.equal(p.content.applicability[0].year_from,null);
  assert.equal(p.content.applicability[0].year_to,null);
  assert.equal(p.content.applicability[0].generation,'');
  const r=await acceptScopedCanonical(db,f.input,f.response,f.auth,f.signed,f.canonical,f.policy);
  assert.equal(r.status,'unverified_scoped');assert.equal(r.publicationAllowed,false);
  assert.equal(queries.filter(s=>s.startsWith('insert into')).length,4);
  assert.ok(queries.every(s=>!s.includes('diagnostic_code_publication')));
});
test('third signature binds the title and requires a different trusted key',()=>{
  const f=canonicalFixture();
  assert.throws(()=>prepareScopedCanonical(f.input,f.response,f.auth,f.signed,{...f.canonical,titleEn:'Changed'},f.policy),/signature/);
  assert.throws(()=>prepareScopedCanonical(f.input,f.response,f.auth,f.signed,f.canonical,{...f.policy,canonicalPublicKeyPem:f.policy.stagingPublicKeyPem}),/Separate trusted/);
});
for(const [option,pattern] of [['changed',/Pending candidate missing or changed/],['missingLink',/Scoped staging link missing/],['collision',/Live catalog collision/],['replay',/already transferred/]] as const){
  test('transaction blocks '+option,async()=>{
    const f=canonicalFixture(),{db,queries}=fakeCanonical(f,{[option]:true});
    await assert.rejects(()=>acceptScopedCanonical(db,f.input,f.response,f.auth,f.signed,f.canonical,f.policy),pattern);
    assert.ok(!queries.some(s=>s.startsWith('insert into')));
  });
}
test('generic publication and driver snapshot cannot expose scoped records even if incorrectly approved',()=>{
  const d={...prepare(canonicalFixture()).content,review_state:'approved'};
  const revision=dtcRevision(d);
  assert.equal(publishedDtc(d,{content_sha256:revision,audience:'driver',permission_basis:'synthetic'},['driver']),null);
  const forged:PublishedDtc={...d,id:'synthetic',revision,audience:'driver'};
  assert.equal(JSON.parse(buildDriverDtcSnapshot([forged]).payload).records.length,0);
});
