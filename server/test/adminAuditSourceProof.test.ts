import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import type {AuditWindow} from '../src/services/adminAuditSnapshot.ts';
import {adminAuditEvidenceCommitment as commit} from '../src/services/adminAuditEvidence.ts';
import {auditProofPurposes,auditKeyFingerprint,adminAuditSourceProofMessage as message,
  createAdminAuditSourceVerifier as create,type AuditSourceProof,type AuditSourcePins} from '../src/ops/adminAuditSourceProof.ts';
const w:AuditWindow={fromMs:100,toMs:200,policy:{revision:'p1',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const c=commit(w,[])!;
function fixture(){
  const pairs=auditProofPurposes.map(()=>generateKeyPairSync('ed25519'));
  const pins=Object.fromEntries(auditProofPurposes.map((p,i)=>[p,{keyId:'source-'+i,publicKey:pairs[i].publicKey}])) as AuditSourcePins;
  const issuer=generateKeyPairSync('ed25519');
  const opts={deployment:'test-only',pins,issuerFingerprint:auditKeyFingerprint(issuer.publicKey),maxProofAgeMs:100};
  const make=(i:number,patch:Partial<Omit<AuditSourceProof,'signature'>>={})=>{
    const a:Omit<AuditSourceProof,'signature'>={schema:'admin-audit-source-proof-v1',purpose:auditProofPurposes[i],
      deployment:opts.deployment,keyId:'source-'+i,fromMs:100,toMs:200,...c,sourceRevision:'review-'+i,
      issuedAtMs:200,expiresAtMs:280+i,outcome:'confirmed',...patch};
    return {...a,signature:sign(null,message(a),pairs[i].privateKey).toString('hex')};
  };
  return {opts,pairs,pins,make,proofs:()=>[0,1,2].map(i=>make(i)),verify:create(opts)!};
}
test('three independent proofs verify exact scope and earliest expiry, order independent',()=>{
  const f=fixture();assert.deepEqual(f.verify(w,c,f.proofs().reverse(),210),{expiresAtMs:280});
});
test('one absent, duplicate, or unexpected purpose cannot substitute independent proof',()=>{
  const f=fixture(),p=f.proofs();
  for(const x of [null,p.slice(1),[p[0],p[0],p[2]],[...p,p[1]],[p[0],p[1],{...p[2],purpose:'other'}]])
    assert.equal(f.verify(w,c,x,210),null);
});
test('validly signed wrong deployment, window, row or policy commitment rejected',()=>{
  const f=fixture();
  for(const patch of [{deployment:'other'},{fromMs:0},{policyDigest:'a'.repeat(64)},{rowsDigest:'b'.repeat(64)},{rowCount:1}]){
    assert.equal(f.verify(w,c,[f.make(0,patch),f.make(1),f.make(2)],210),null);
  }
});
test('signature, shape, wrong purpose/key and clock failures deny approval',()=>{
  const f=fixture(),p=f.proofs();
  for(const bad of [{...p[0],signature:'0'.repeat(128)},{...p[0],extra:'private'},
    f.make(0,{purpose:'historical_attribution',keyId:'source-1'}),f.make(0,{expiresAtMs:3000}),
    f.make(0,{issuedAtMs:211}),f.make(0,{expiresAtMs:210})])
    assert.equal(f.verify(w,c,[bad,p[1],p[2]],210),null);
  assert.equal(f.verify(w,c,p,280),null);
});
test('pins must be independent from each other and issuer; duplicate IDs denied',()=>{
  const f=fixture();
  const bad={...f.pins,historical_attribution:{...f.pins.historical_attribution,publicKey:f.pins.writer_provenance.publicKey}};
  assert.equal(create({...f.opts,pins:bad}),null);
  assert.equal(create({...f.opts,issuerFingerprint:auditKeyFingerprint(f.pins.writer_provenance.publicKey)}),null);
  assert.equal(create({...f.opts,pins:{...f.pins,retention_completeness:{...f.pins.retention_completeness,keyId:'source-0'}}}),null);
});
