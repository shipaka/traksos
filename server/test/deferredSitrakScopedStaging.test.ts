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
function fakeScoped(f:ReturnType<typeof scopedFixture>,opts:{missing?:boolean;changed?:boolean;collision?:boolean;replay?:boolean}={}){
  const h=prepareDeferredHandoff(f.input,f.response,f.auth,f.policy),queries:string[]=[];
  const stored={packet_sha256:h.packetSha256,response_sha256:h.responseSha256,
    registry_sha256:h.registrySha256,source_row:h.sourceRow,evidence_sha256:h.evidenceSha256,catalog_snapshot_sha256:h.catalogSnapshotSha256,
    protocol:h.protocol,code:h.code,scope_json:opts.changed?'{}':JSON.stringify(h.scope),scope_sha256:h.scopeSha256,
    operator_name:h.operator,moderator_name:h.moderator,authorization_sha256:h.authorizationSha256,authorized_database:h.database,authorized_role:h.role,
    received_at:'2026-12-02T18:45:00Z'};
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{
      queries.push(sql);
      if(opts.collision&&sql.startsWith('select protocol,code from diagnostic_codes '))return [{protocol:'J1939',code:'00171:20'}] as T[];
      if(sql.startsWith('insert into diagnostic_code_candidates'))return [{id:f.plan.candidateId}] as T[];
      if(sql.startsWith('insert into diagnostic_deferred_staging_links'))return [{candidate_id:f.plan.candidateId}] as T[];
      return [];
    },
    async one<T>(sql:string):Promise<T|null>{
      queries.push(sql);
      if(sql.includes('current_database'))return {database:f.policy.database,role:f.policy.role} as T;
      if(sql.startsWith('select * from diagnostic_deferred_handoffs'))return opts.missing?null:stored as T;
      if(sql.startsWith('select candidate_id'))return opts.replay?{candidate_id:f.plan.candidateId} as T:null;
      if(sql.includes('clock_timestamp'))return {now:'2026-12-02T19:00:00Z'} as T;
      return null;
    }
  };
  const db:Db={...q,driver:'pg',tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {db,queries};
}
test('scoped candidate retains exact scope link, remains pending and never writes canonical catalog',async()=>{
  const f=scopedFixture(),{db,queries}=fakeScoped(f);
  const p=prepareScopedStaging(f.input,f.response,f.auth,f.signed,f.policy);
  assert.equal(p.candidate.evidence,'candidate');
  assert.equal(p.candidate.variant,'SCOPE-SHA256:'+p.handoff.scopeSha256.toUpperCase());
  assert.equal(p.candidateId,f.plan.candidateId);
  const r=await insertScopedStaging(db,f.input,f.response,f.auth,f.signed,f.policy);
  assert.equal(r.status,'scoped_pending');assert.equal(r.publicationAllowed,false);
  assert.equal(queries.filter(s=>s.startsWith('insert into')).length,2);
  assert.ok(queries.every(s=>!s.startsWith('insert into diagnostic_codes')));
});
test('second signature requires a different trusted key and exact candidate binding',()=>{
  const f=scopedFixture();
  assert.throws(()=>prepareScopedStaging(f.input,f.response,f.auth,{...f.signed,candidateId:'0'.repeat(64)},f.policy),/binding/);
  assert.throws(()=>prepareScopedStaging(f.input,f.response,f.auth,f.signed,{...f.policy,stagingPublicKeyPem:f.policy.publicKeyPem}),/Separate trusted/);
  assert.throws(()=>prepareScopedStaging(f.input,f.response,f.auth,{...f.signed,signature:Buffer.alloc(64).toString('base64')},f.policy),/signature/);
});
for(const [option,pattern] of [['missing',/handoff missing/],['changed',/differs/],['collision',/Live catalog collision/],['replay',/already linked/]] as const){
  test('transaction blocks '+option,async()=>{
    const f=scopedFixture(),{db,queries}=fakeScoped(f,{[option]:true});
    await assert.rejects(()=>insertScopedStaging(db,f.input,f.response,f.auth,f.signed,f.policy),pattern);
    assert.ok(!queries.some(s=>s.startsWith('insert into')));
  });
}
test('generic staging intake cannot bypass scoped origin or variant reservation',async()=>{
  const f=scopedFixture(),{db,queries}=fakeScoped(f);
  const p=prepareScopedStaging(f.input,f.response,f.auth,f.signed,f.policy);
  const raw=JSON.stringify({schema:1,origin:DEFERRED_STAGING_ORIGIN,records:[p.candidate]});
  await assert.rejects(()=>stageIntake(db,raw),/signed staging handoff/);
  await assert.rejects(()=>stageIntake(db,JSON.stringify({schema:1,origin:'OTHER',records:[p.candidate]})),/signed staging handoff/);
  assert.equal(queries.length,0);
});
test('generic acceptance cannot promote a scoped deferred candidate',async()=>{
  const f=scopedFixture(),p=prepareScopedStaging(f.input,f.response,f.auth,f.signed,f.policy);
  const writes:string[]=[];
  const q={one:async()=>({...p.candidate,id:p.candidateId,origin:DEFERRED_STAGING_ORIGIN,review_state:'pending',source_url:p.candidate.source}),query:async(sql:string)=>{writes.push(sql);return [];}} as unknown as Queryable;
  const db={tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  await assert.rejects(()=>reviewCandidate(db,{candidateId:p.candidateId,reviewer:'test',reason:'synthetic',decision:'accepted',titleEn:'Test',titleRu:'Тест',sourceLicense:'test'}),/applicability-preserving/);
  assert.equal(writes.length,0);
});
