import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {adminAuditEvidenceCommitment,adminAuditEvidenceMessage,createAdminAuditEvidenceVerifier,type AuditEvidenceAttestation} from '../src/services/adminAuditEvidence.ts';
import {createAdminAuditProtectedStore as create,type AdminAuditProtectedStoreOptions} from '../src/services/adminAuditProtectedStore.ts';
const id='00000000-0000-4000-8000-000000000001';
const window={fromMs:100,toMs:200,policy:{revision:'p1',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
function fixture(){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const fingerprint=createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
  const unsigned:Omit<AuditEvidenceAttestation,'signature'>={schema:'admin-audit-evidence-v1',deployment:'synthetic-prod',keyId:'k1',
    fromMs:100,toMs:200,...adminAuditEvidenceCommitment(window,[])!,issuedAtMs:200,expiresAtMs:300,coverage:'complete',
    writerProvenance:true,historicalAttribution:true,retentionVerified:true};
  const row={enabled:true,owner_id:id,generation:'1',window:structuredClone(window),key_id:'k1',fingerprint,
    attestation:{...unsigned,signature:sign(null,adminAuditEvidenceMessage(unsigned),privateKey).toString('hex')}};
  let current:typeof row|null=row;
  const calls:string[]=[];
  const q:Queryable={async query<T>():Promise<T[]>{throw Error('unexpected write');},async one<T>(sql:string):Promise<T|null>{
    calls.push(sql);return sql.includes('clock_timestamp')?{now_ms:'210'} as T:current as T|null;
  }};
  const o:AdminAuditProtectedStoreOptions={deployment:'synthetic-prod',ownerId:id,sandbox:false,adminPhones:['+79000000001'],
    moderatorPhones:[],pinnedKeys:{k1:publicKey},maxAttestationAgeMs:100};
  return {o,q,row,calls,store:create(o)!,set:(v:typeof row|null)=>{current=v;}};
}
test('read-only selected policy and signed evidence verify with pinned public key',async()=>{
  const f=fixture(),p=await f.store.readPolicy(f.q);assert.ok(p);assert.equal(p.ownerId,id);assert.deepEqual(p.window,window);
  assert.equal(await createAdminAuditEvidenceVerifier(f.store.evidence)(f.q,window,[]),'complete');
  assert.ok(f.calls.every(sql=>sql.trim().startsWith('select')));
  assert.ok(f.calls[0].includes('k.enabled=true'));
});
test('disabled or missing row and wrong owner or fingerprint fail closed',async()=>{
  const f=fixture();
  for(const row of [null,{...f.row,enabled:false},{...f.row,owner_id:'wrong'},{...f.row,fingerprint:'0'.repeat(64)}]){
    f.set(row);assert.equal(await f.store.readPolicy(f.q),null);assert.equal(await f.store.evidence.resolveKey(f.q,'k1'),null);
  }
});
test('generation and signature changes bind different authority epoch',async()=>{
  const f=fixture(),p=(await f.store.readPolicy(f.q))!;
  f.set({...f.row,generation:'2'});assert.notEqual((await f.store.readPolicy(f.q))?.epoch,p.epoch);
  f.set({...f.row,attestation:{...f.row.attestation,signature:'a'.repeat(128)}});
  assert.notEqual((await f.store.readPolicy(f.q))?.epoch,p.epoch);
  assert.equal(await createAdminAuditEvidenceVerifier(f.store.evidence)(f.q,window,[]),'unavailable');
});
test('wrong scope, policy digest, deployment and key ID fail closed',async()=>{
  const f=fixture();
  for(const a of [{...f.row.attestation,fromMs:0},{...f.row.attestation,policyDigest:'a'.repeat(64)},
    {...f.row.attestation,deployment:'other'},{...f.row.attestation,keyId:'other'}]){
    f.set({...f.row,attestation:a});assert.equal(await f.store.readPolicy(f.q),null);
  }
  f.set(f.row);assert.equal(await f.store.evidence.load(f.q,{...window,fromMs:0,toMs:100}),null);
});
test('invalid protected configuration and private key rejected',()=>{
  const f=fixture(),{privateKey}=generateKeyPairSync('ed25519');
  for(const o of [{...f.o,sandbox:true},{...f.o,ownerId:'bad'},{...f.o,pinnedKeys:{}},
    {...f.o,pinnedKeys:{k1:privateKey}},{...f.o,adminPhones:[]},{...f.o,maxAttestationAgeMs:0}])
    assert.equal(create(o),null);
});
test('bad generation, SQL failure and unpinned key are unavailable',async()=>{
  const f=fixture();
  for(const generation of ['0','01','-1','9223372036854775808']){
    f.set({...f.row,generation});assert.equal(await f.store.readPolicy(f.q),null);
  }
  f.set({...f.row,key_id:'untrusted'});assert.equal(await f.store.readPolicy(f.q),null);
  f.q.one=async()=>{throw Error('private database error');};
  assert.equal(await f.store.readPolicy(f.q),null);assert.equal(await f.store.evidence.load(f.q,window),null);
});
