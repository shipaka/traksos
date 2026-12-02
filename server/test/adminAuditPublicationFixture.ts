import {generateKeyPairSync,sign} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuditWindow} from '../src/services/adminAuditSnapshot.ts';
import {adminAuditEvidenceCommitment,adminAuditEvidenceMessage,type AuditEvidenceAttestation} from '../src/services/adminAuditEvidence.ts';
import {adminAuditPublicationApprovalMessage,adminAuditPublicationDigest,type AuditPublicationApproval,type AuditPublicationInput} from '../src/ops/adminAuditPublicationApproval.ts';
import type {AuditPublicationOptions} from '../src/ops/adminAuditEvidencePublication.ts';

export const window:AuditWindow={fromMs:100,toMs:200,policy:{revision:'test-only',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
export const raw={id:'42',actor_id:null,action:'user.roles',section:'redacted',at_ms:'150'};
export const rows=[{id:raw.id,actorId:null,action:raw.action,target:raw.section,occurredAtMs:150}];
export const caller={login:'audit_publisher',effective:'audit_publisher',db:'audit_test',primary:true,
  read_only:'off',isolation:'repeatable read',backend_pid:1234,now_ms:'220'};
export function fixture(o:{first?:unknown;last?:unknown;raw?:unknown;cas?:unknown;current?:unknown;commitFails?:boolean;readOnly?:boolean}={}){
  const signer=generateKeyPairSync('ed25519'),approver=generateKeyPairSync('ed25519');
  const opts:AuditPublicationOptions={enabled:true,sandbox:false,deployment:'test-only',
    ownerId:'00000000-0000-4000-8000-000000000001',keyId:'evidence-key',evidenceKey:signer.publicKey,
    approvalKeyId:'approval-key',approvalKey:approver.publicKey,maxAttestationAgeMs:100,maxApprovalAgeMs:100,
    publisherRole:caller.login,expectedDatabase:caller.db};
  const attest=(patch:Partial<Omit<AuditEvidenceAttestation,'signature'>>={})=>{
    const a:Omit<AuditEvidenceAttestation,'signature'>={schema:'admin-audit-evidence-v1',deployment:opts.deployment,
      keyId:opts.keyId,fromMs:100,toMs:200,...adminAuditEvidenceCommitment(window,rows)!,
      issuedAtMs:205,expiresAtMs:285,coverage:'complete',writerProvenance:true,historicalAttribution:true,retentionVerified:true,...patch};
    return {...a,signature:sign(null,adminAuditEvidenceMessage(a),signer.privateKey).toString('hex')};
  };
  const approve=(a:AuditEvidenceAttestation,w=window,patch:Partial<Omit<AuditPublicationApproval,'signature'>>={})=>{
    const p:Omit<AuditPublicationApproval,'signature'>={schema:'admin-audit-publication-approval-v1',
      deployment:opts.deployment,ownerId:opts.ownerId,expectedGeneration:'42',approvalKeyId:opts.approvalKeyId,
      evidenceDigest:adminAuditPublicationDigest(w,a)??'0'.repeat(64),issuedAtMs:210,expiresAtMs:270,...patch};
    return {...p,signature:sign(null,adminAuditPublicationApprovalMessage(p),approver.privateKey).toString('hex')};
  };
  const input=():AuditPublicationInput=>{const a=attest();return {window:structuredClone(window),attestation:a,approval:approve(a)};};
  let reads=0,tx=0;const calls:{sql:string;params?:unknown[]}[]=[];
  const base={...caller,read_only:o.readOnly?'on':'off'};
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      calls.push({sql,params});return (sql.includes('from audit_log')?o.raw??[raw]:[]) as T[];
    },
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});
      if(sql.includes('session_user::text'))return (++reads===1?o.first??base:o.last??base) as T;
      if(sql.includes('admin_audit_publish_disabled'))return (o.cas===undefined?{generation:'43'}:o.cas) as T|null;
      if(sql.includes('admin_audit_publication_current'))return (o.current===undefined?{matches:true}:o.current) as T|null;
      if(sql.includes('clock_timestamp()'))return {now_ms:'220'} as T;
      throw Error('unexpected SQL');
    }
  };
  const db:Db={driver:'pg',query:async()=>{throw Error('no pool');},one:async()=>{throw Error('no pool');},
    exec:async()=>{throw Error('no direct execution');},close:async()=>{},tx:async fn=>{tx++;const result=await fn(q);
      if(o.commitFails)throw Error('unknown commit');return result;}};
  return {opts,db,input,attest,approve,calls,count:()=>tx,signer,approver};
}
