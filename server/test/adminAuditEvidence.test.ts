import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import type {AuditWindow} from '../src/services/adminAuditSnapshot.ts';
import type {AuditObservation} from '../src/domain/adminAuditSignals.ts';
import {adminAuditEvidenceCommitment as commit,adminAuditEvidenceMessage as message,createAdminAuditEvidenceVerifier,
  type AuditEvidenceAttestation,type AuditEvidencePorts} from '../src/services/adminAuditEvidence.ts';
const window:AuditWindow={fromMs:100,toMs:200,policy:{revision:'p1',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const rows:AuditObservation[]=[{id:'2',actorId:null,action:'user.roles',target:'redacted',occurredAtMs:150},
  {id:'10',actorId:'00000000-0000-4000-8000-000000000001',action:'settings.update',target:'pricing',occurredAtMs:160}];
function fixture(){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  let now='210',loaded:unknown;
  const unsigned:Omit<AuditEvidenceAttestation,'signature'>={schema:'admin-audit-evidence-v1',deployment:'synthetic-prod',keyId:'k1',
    fromMs:100,toMs:200,...commit(window,rows)!,issuedAtMs:200,expiresAtMs:300,coverage:'complete',
    writerProvenance:true,historicalAttribution:true,retentionVerified:true};
  const attest=(o:Partial<typeof unsigned>={})=>{const a={...unsigned,...o};return {...a,signature:sign(null,message(a),privateKey).toString('hex')};};
  loaded=attest();
  const q:Queryable={async query<T>():Promise<T[]>{return [];},async one<T>():Promise<T|null>{return {now_ms:now} as T;}};
  const p:AuditEvidencePorts={deployment:'synthetic-prod',maxAttestationAgeMs:100,load:async()=>loaded,
    resolveKey:async(_q,k)=>k==='k1'?publicKey:null};
  return {p,q,attest,set:(a:unknown)=>{loaded=a;},clock:(n:string)=>{now=n;},
    verify:(w=window,r=rows)=>createAdminAuditEvidenceVerifier(p)(q,w,r)};
}
test('valid independent signed exact commitment is complete and row order independent',async()=>{
  const f=fixture();assert.equal(await f.verify(),'complete');
  assert.equal(await f.verify(window,[...rows].reverse()),'complete');
  assert.deepEqual(commit(window,rows),commit(window,[...rows].reverse()));
});
test('row removal, addition, altered attribution and late event invalidate commitment',async()=>{
  const f=fixture();
  for(const r of [rows.slice(0,1),[...rows,{...rows[0],id:'3'}],[{...rows[0],actorId:rows[1].actorId},rows[1]],
    [{...rows[0],occurredAtMs:151},rows[1]]])assert.equal(await f.verify(window,r),'unavailable');
});
test('duplicate, unmapped, unredacted and out of window rows are rejected',()=>{
  for(const r of [[...rows,rows[0]],[{...rows[0],action:'unknown'}],[{...rows[0],target:'private'}],[{...rows[0],occurredAtMs:200}]])
    assert.equal(commit(window,r),null);
});
test('policy semantic changes and different deployment cannot reuse evidence',async()=>{
  const f=fixture(),w=structuredClone(window);w.policy.thresholds.role_change.critical=3;
  assert.equal(await f.verify(w),'unavailable');f.set(f.attest({deployment:'other'}));assert.equal(await f.verify(),'unavailable');
});
test('signed partial claims cannot become complete',async()=>{
  const f=fixture();for(const o of [{coverage:'partial' as const},{writerProvenance:false},{historicalAttribution:false},{retentionVerified:false}]){
    f.set(f.attest(o));assert.equal(await f.verify(),'partial');
  }
});
test('signature tampering, missing key and malformed extra fields fail closed',async()=>{
  const f=fixture();const a=f.attest();f.set({...a,rowCount:1});assert.equal(await f.verify(),'unavailable');
  f.set({...a,signature:'0'.repeat(128)});assert.equal(await f.verify(),'unavailable');
  f.set({...a,extra:'private'});assert.equal(await f.verify(),'unavailable');
  f.set(a);f.p.resolveKey=async()=>null;assert.equal(await f.verify(),'unavailable');
});
test('expired, future or overly long attestation rejected by DB clock',async()=>{
  const f=fixture();for(const n of ['199','300','bad']){f.clock(n);assert.equal(await f.verify(),'unavailable');}
  f.clock('210');f.set(f.attest({expiresAtMs:301}));assert.equal(await f.verify(),'unavailable');
});
test('absence is not zero; independently attested empty window is permitted',async()=>{
  const f=fixture();f.set(null);assert.equal(await f.verify(window,[]),'unavailable');
  f.set(f.attest(commit(window,[])!));assert.equal(await f.verify(window,[]),'complete');
});
