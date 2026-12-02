import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import type {AuditWindow} from '../src/services/adminAuditSnapshot.ts';
import type {AuditObservation} from '../src/domain/adminAuditSignals.ts';
import {adminAuditEvidenceCommitment as commit,createAdminAuditEvidenceVerifier} from '../src/services/adminAuditEvidence.ts';
import {auditProofPurposes,adminAuditSourceProofMessage as message,type AuditSourcePins,type AuditSourceProof} from '../src/ops/adminAuditSourceProof.ts';
import {createAdminAuditEvidenceIssuer as create,type AuditEvidenceIssuerOptions} from '../src/ops/adminAuditEvidenceIssuer.ts';
const w:AuditWindow={fromMs:100,toMs:200,policy:{revision:'p1',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const rows:AuditObservation[]=[{id:'9007199254740993',actorId:null,action:'user.roles',target:'redacted',occurredAtMs:150}];
function fixture(){
  const source=auditProofPurposes.map(()=>generateKeyPairSync('ed25519'));
  const pair=generateKeyPairSync('ed25519');
  const opts:AuditEvidenceIssuerOptions={enabled:true,sandbox:false,deployment:'test-only',keyId:'final',
    signingKey:pair.privateKey,maxProofAgeMs:100,maxAttestationAgeMs:60,
    sourcePins:Object.fromEntries(auditProofPurposes.map((p,i)=>[p,{keyId:'source-'+i,publicKey:source[i].publicKey}])) as AuditSourcePins};
  const proofs=(r:AuditObservation[]=rows)=>auditProofPurposes.map((purpose,i)=>{
    const a:Omit<AuditSourceProof,'signature'>={schema:'admin-audit-source-proof-v1',purpose,deployment:opts.deployment,
      keyId:'source-'+i,fromMs:100,toMs:200,...commit(w,r)!,sourceRevision:'revision-'+i,issuedAtMs:200,expiresAtMs:260+i,outcome:'confirmed'};
    return {...a,signature:sign(null,message(a),source[i].privateKey).toString('hex')};
  });
  const q:Queryable={async query<T>():Promise<T[]>{return [];},async one<T>():Promise<T|null>{return {now_ms:'210'} as T;}};
  return {opts,pair,proofs,issue:create(opts)!,q,input:()=>({window:w,rows,proofs:proofs(),nowMs:210})};
}
test('issuer interoperates with existing runtime verifier and bounds expiry by shortest proof',async()=>{
  const f=fixture(),r=f.issue(f.input());assert.equal(r.status,'issued');if(r.status!=='issued')throw Error('issue denied');
  assert.equal(r.attestation.expiresAtMs,260);
  const verify=createAdminAuditEvidenceVerifier({deployment:f.opts.deployment,maxAttestationAgeMs:60,
    load:async()=>r.attestation,resolveKey:async()=>f.pair.publicKey});
  assert.equal(await verify(f.q,w,rows),'complete');
  assert.equal(await verify(f.q,w,[]),'unavailable');
  assert.equal(Object.keys(r.attestation).length,15);
});
test('missing independent proof never becomes signed evidence even for empty window',()=>{
  const f=fixture();assert.deepEqual(f.issue({...f.input(),rows:[],proofs:[]}),{status:'unavailable'});
  assert.equal(f.issue({...f.input(),rows:[],proofs:f.proofs([])}).status,'issued');
});
test('changed row attribution or policy cannot reuse approvals',()=>{
  const f=fixture(),input=f.input(),other=structuredClone(w);other.policy.thresholds.role_change.critical=3;
  for(const v of [{...input,rows:[{...rows[0],occurredAtMs:151}]},{...input,window:other},{...input,rows:[...rows,...rows]}]){
    assert.deepEqual(f.issue(v),{status:'unavailable'});
  }
});
test('no source proof expiry extension, future window or stale proof',()=>{
  const f=fixture();for(const nowMs of [199,260,261,NaN])assert.deepEqual(f.issue({...f.input(),nowMs}),{status:'unavailable'});
  const shorter=create({...f.opts,maxAttestationAgeMs:10})!(f.input());
  assert.equal(shorter.status,'issued');if(shorter.status==='issued')assert.equal(shorter.attestation.expiresAtMs,220);
});
test('explicit offline configuration and separate Ed25519 signer mandatory',()=>{
  const f=fixture();for(const o of [null,{...f.opts,enabled:false},{...f.opts,sandbox:true},{...f.opts,signingKey:f.pair.publicKey},
    {...f.opts,keyId:'source-0'},{...f.opts,maxAttestationAgeMs:86400001}])assert.equal(create(o),null);
});
