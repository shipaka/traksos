import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuditWindow} from '../src/services/adminAuditSnapshot.ts';
import {adminAuditEvidenceCommitment as commit} from '../src/services/adminAuditEvidence.ts';
import {auditProofPurposes,adminAuditSourceProofMessage as message,type AuditSourcePins,type AuditSourceProof} from '../src/ops/adminAuditSourceProof.ts';
import {createAdminAuditEvidenceIssuance as create,type AuditEvidenceIssuanceOptions} from '../src/ops/adminAuditEvidenceIssuance.ts';
const w:AuditWindow={fromMs:100,toMs:200,policy:{revision:'p1',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const raw={id:'42',actor_id:null,action:'user.roles',section:'redacted',at_ms:'150'};
const rows=[{id:raw.id,actorId:null,action:raw.action,target:raw.section,occurredAtMs:150}];
const identity={login:'audit_collector',effective:'audit_collector',db:'audit_test',primary:true,
  read_only:'on',isolation:'repeatable read',backend_pid:1234,now_ms:'210'};
function fixture(o:{first?:unknown;last?:unknown;raw?:unknown;commitFails?:boolean}={}){
  const source=auditProofPurposes.map(()=>generateKeyPairSync('ed25519')),signer=generateKeyPairSync('ed25519');
  const opts:AuditEvidenceIssuanceOptions={enabled:true,sandbox:false,deployment:'test-only',keyId:'final',signingKey:signer.privateKey,
    maxProofAgeMs:100,maxAttestationAgeMs:50,collectorRole:identity.login,expectedDatabase:identity.db,window:w,
    sourcePins:Object.fromEntries(auditProofPurposes.map((p,i)=>[p,{keyId:'source-'+i,publicKey:source[i].publicKey}])) as AuditSourcePins};
  const proofs=()=>auditProofPurposes.map((purpose,i)=>{
    const a:Omit<AuditSourceProof,'signature'>={schema:'admin-audit-source-proof-v1',purpose,deployment:opts.deployment,
      keyId:'source-'+i,fromMs:100,toMs:200,...commit(w,rows)!,sourceRevision:'r'+i,issuedAtMs:200,expiresAtMs:260+i,outcome:'confirmed'};
    return {...a,signature:sign(null,message(a),source[i].privateKey).toString('hex')};
  });
  let tx=0,reads=0;const calls:string[]=[];
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{calls.push(sql.includes('from audit_log')?'projection':sql);
      return (sql.includes('from audit_log')?o.raw??[raw]:[]) as T[];},
    async one<T>():Promise<T|null>{calls.push('identity');return (++reads===1?o.first??identity:o.last??identity) as T;}
  };
  const db:Db={driver:'pg',query:async()=>{throw Error('no pool');},one:async()=>{throw Error('no pool');},
    exec:async()=>{throw Error('no writes');},close:async()=>{},tx:async fn=>{tx++;const r=await fn(q);if(o.commitFails)throw Error('commit');return r;}};
  return {db,opts,proofs,run:create(db,opts)!,calls,count:()=>tx};
}
test('offline issuance uses exact primary read-only snapshot and actual projection',async()=>{
  const f=fixture(),r=await f.run(f.proofs());assert.equal(r.status,'issued');assert.equal(f.count(),1);
  assert.deepEqual(f.calls,['set transaction isolation level repeatable read read only',
    'set local search_path = pg_catalog, public, pg_temp',"set local statement_timeout = '3000ms'",
    "set local lock_timeout = '1000ms'",'identity','projection','identity']);
  if(r.status==='issued')assert.equal(r.attestation.rowsDigest,commit(w,rows)!.rowsDigest);
});
test('wrong login/database, standby, non-read-only and future window stop before source',async()=>{
  for(const first of [{...identity,login:'runtime'},{...identity,effective:'runtime'},{...identity,db:'other'},
    {...identity,primary:false},{...identity,read_only:'off'},{...identity,isolation:'read committed'},{...identity,now_ms:'199'}]){
    const f=fixture({first});assert.deepEqual(await f.run(f.proofs()),{status:'unavailable'});assert.ok(!f.calls.includes('projection'));
  }
});
test('scope or clock changed during collection denies signing',async()=>{
  for(const last of [{...identity,backend_pid:1235},{...identity,now_ms:'209'},{...identity,now_ms:'260'},
    {...identity,effective:'runtime'}]){
    const f=fixture({last});assert.deepEqual(await f.run(f.proofs()),{status:'unavailable'});
  }
});
test('independent source mismatch, duplicate or overflow fail closed',async()=>{
  for(const rawRows of [[],[{...raw,at_ms:'151'}],[raw,raw],Array(20001).fill(raw)]){
    const f=fixture({raw:rawRows});assert.deepEqual(await f.run(f.proofs()),{status:'unavailable'});
  }
});
test('transaction commit failure never returns generated attestation',async()=>{
  const f=fixture({commitFails:true});assert.deepEqual(await f.run(f.proofs()),{status:'unavailable'});
});
test('unsupported driver, sandbox and malformed config rejected; missing proofs do not begin transaction',async()=>{
  const f=fixture();assert.equal(create({...f.db,driver:'mini'},f.opts),null);
  for(const o of [null,{...f.opts,sandbox:true},{...f.opts,enabled:false},{...f.opts,expectedDatabase:'sandbox_test'},
    {...f.opts,collectorRole:'bad role'}])assert.equal(create(f.db,o),null);
  assert.deepEqual(await f.run([]),{status:'unavailable'});assert.equal(f.count(),0);
});
