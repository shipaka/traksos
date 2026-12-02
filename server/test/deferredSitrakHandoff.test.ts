import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db, Queryable } from '../src/db/index.ts';
import { appendDeferredDecision, type ArtifactStatus } from '../src/domain/deferredSitrakDecisions.ts';
import { buildDeferredModeration, type ModerationInputs } from '../src/domain/deferredSitrakModeration.ts';
import { handoffAuthorizationBytes, prepareDeferredHandoff, insertDeferredHandoff } from '../src/domain/deferredSitrakHandoff.ts';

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
type Fixture=ReturnType<typeof fixture>;
function fakeDb(f:Fixture,options:{wrongTarget?:boolean;collision?:boolean;replay?:boolean;expired?:boolean}={}){
  const queries:string[]=[];
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{
      queries.push(sql);
      if(options.collision&&sql.includes('select protocol,code from diagnostic_codes '))return [{protocol:'J1939',code:'00171:20'}] as T[];
      if(sql.includes('insert into diagnostic_deferred_handoffs'))return [{packet_sha256:f.packet.packetSha256}] as T[];
      return [];
    },
    async one<T>(sql:string):Promise<T|null>{
      queries.push(sql);
      if(sql.includes('current_database'))return {database:options.wrongTarget?'traksos':f.policy.database,role:f.policy.role,now:options.expired?'2026-12-02T21:00:00Z':'2026-12-02T19:00:00Z'} as T;
      if(sql.includes('clock_timestamp'))return {now:'2026-12-02T19:00:00Z'} as T;
      if(options.replay&&sql.includes('registry_sha256'))return {packet_sha256:f.packet.packetSha256} as T;
      return null;
    }
  };
  const db:Db={...q,driver:'pg',tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {db,queries};
}
test('signed handoff is confined to the quarantine inbox',async()=>{
  const f=fixture(),{db,queries}=fakeDb(f);
  const p=prepareDeferredHandoff(f.input,f.response,f.auth,f.policy);
  assert.equal(p.code,'171:20');assert.equal(p.publicationAllowed,false);
  const r=await insertDeferredHandoff(db,f.input,f.response,f.auth,f.policy);
  assert.equal(r.status,'quarantined_handoff_pending');assert.equal(r.canonicalImportAllowed,false);
  assert.ok(queries.some(s=>s.startsWith('lock table')));
  assert.equal(queries.filter(s=>s.startsWith('insert into')).length,1);
  assert.ok(queries.some(s=>s.startsWith('insert into diagnostic_deferred_handoffs')));
});
test('signature and target are bound to exact response and packet',()=>{
  const f=fixture();
  assert.throws(()=>prepareDeferredHandoff(f.input,f.response,{...f.auth,signature:Buffer.alloc(64).toString('base64')},f.policy),/signature/);
  assert.throws(()=>prepareDeferredHandoff(f.input,Buffer.concat([f.response,Buffer.from(' ')]),f.auth,f.policy),/binding/);
  assert.throws(()=>prepareDeferredHandoff(f.input,f.response,f.auth,{...f.policy,database:'traksos'}),/isolated/);
  assert.throws(()=>prepareDeferredHandoff(f.input,f.response,f.auth,{...f.policy,role:'other_role'}),/binding/);
});
test('authorization expires even while packet remains within review window',()=>{
  const f=fixture();assert.throws(()=>prepareDeferredHandoff({...f.input,asOf:'2026-12-02T20:01:00Z'},f.response,f.auth,f.policy),/time window/);
});
test('changed evidence invalidates signed handoff',()=>{
  const f=fixture();assert.throws(()=>prepareDeferredHandoff({...f.input,evidence:Buffer.concat([f.input.evidence,Buffer.from(' ')])},f.response,f.auth,f.policy),/no longer current/);
});
for(const [option,pattern] of [['wrongTarget',/identity mismatch/],['collision',/Live catalog collision/],['replay',/already handed off/],['expired',/expired at database/]] as const){
  test('transaction blocks '+option,async()=>{
    const f=fixture(),{db,queries}=fakeDb(f,{[option]:true});
    await assert.rejects(()=>insertDeferredHandoff(db,f.input,f.response,f.auth,f.policy),pattern);
    assert.ok(!queries.some(s=>s.startsWith('insert into')));
  });
}
