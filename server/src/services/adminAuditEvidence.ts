import {createHash,verify,type KeyObject} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import {auditCategories,summarizeAdminAuditSignals,type AuditObservation} from '../domain/adminAuditSignals.ts';
import type {AuditWindow,AdminAuditAuthority} from './adminAuditSnapshot.ts';

const actions=new Set(['user.roles','balance.adjust','client.fee','client.bonus','order.discount','payment.refund','payment.invoice_refund_confirmed']);
const settings=new Set(['pricing','fees','payments','referral','cancel','amount','dispatch']);
const token=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,120}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v),'utf8').digest('hex');
const keys=['schema','deployment','keyId','fromMs','toMs','policyDigest','rowsDigest','rowCount','issuedAtMs','expiresAtMs',
  'coverage','writerProvenance','historicalAttribution','retentionVerified','signature'] as const;
export type AuditEvidenceAttestation={
  schema:'admin-audit-evidence-v1';deployment:string;keyId:string;fromMs:number;toMs:number;
  policyDigest:string;rowsDigest:string;rowCount:number;issuedAtMs:number;expiresAtMs:number;
  coverage:'complete'|'partial';writerProvenance:boolean;historicalAttribution:boolean;retentionVerified:boolean;signature:string;
};
export interface AuditEvidencePorts{
  deployment:string;maxAttestationAgeMs:number;
  // Current independently controlled key allowlist; must honor revocation.
  resolveKey(q:Queryable,keyId:string):Promise<KeyObject|null>;
  // Exact current attestation, not a local count/hash regenerated from audit_log.
  load(q:Queryable,window:AuditWindow):Promise<unknown>;
}
/** Versioned, ordered commitment to exact mapped projection (no audit payload). */
export function adminAuditEvidenceCommitment(w:AuditWindow,rows:readonly AuditObservation[]){
  try{
    if(summarizeAdminAuditSignals({...w,coverage:'complete',observations:rows}).status!=='complete')return null;
    const seen=new Set<string>();
    for(const r of rows){
      if(seen.has(r.id)||!(actions.has(r.action)&&r.target==='redacted'||r.action==='settings.update'&&settings.has(r.target)))return null;
      seen.add(r.id);
    }
    const ordered=[...rows].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:BigInt(a.id)>BigInt(b.id)?1:0);
    return {policyDigest:hash(['admin-audit-policy-v1',w.fromMs,w.toMs,w.policy.revision,w.policy.windowMs,
      ...auditCategories.map(k=>[k,w.policy.thresholds[k].warning,w.policy.thresholds[k].critical])]),
      rowsDigest:hash(['admin-audit-mapped-rows-v1',...ordered.map(r=>[r.id,r.actorId,r.action,r.target,r.occurredAtMs])]),rowCount:ordered.length};
  }catch{return null;}
}
// Canonical message contract for independent signer. This module cannot sign.
export function adminAuditEvidenceMessage(a:Omit<AuditEvidenceAttestation,'signature'>):Buffer{
  return Buffer.from(JSON.stringify(['traksos.admin.audit.evidence.v1',a.schema,a.deployment,a.keyId,a.fromMs,a.toMs,
    a.policyDigest,a.rowsDigest,a.rowCount,a.issuedAtMs,a.expiresAtMs,a.coverage,a.writerProvenance,a.historicalAttribution,a.retentionVerified]),'utf8');
}
function decode(x:unknown):AuditEvidenceAttestation|null{
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.getPrototypeOf(x)!==Object.prototype||
    Object.keys(x).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(x,k)))return null;
  const a=x as AuditEvidenceAttestation;
  if(a.schema!=='admin-audit-evidence-v1'||!token(a.deployment)||!token(a.keyId)||!time(a.fromMs)||!time(a.toMs)||
    !digest(a.policyDigest)||!digest(a.rowsDigest)||!Number.isSafeInteger(a.rowCount)||a.rowCount<0||a.rowCount>20000||
    !time(a.issuedAtMs)||!time(a.expiresAtMs)||a.issuedAtMs<a.toMs||a.expiresAtMs<=a.issuedAtMs||
    (a.coverage!=='complete'&&a.coverage!=='partial')||typeof a.writerProvenance!=='boolean'||
    typeof a.historicalAttribution!=='boolean'||typeof a.retentionVerified!=='boolean'||
    typeof a.signature!=='string'||!/^[0-9a-f]{128}$/.test(a.signature))return null;
  return {...a};
}
export function createAdminAuditEvidenceVerifier(p:AuditEvidencePorts):AdminAuditAuthority['verifyEvidence']{
  const deployment=p.deployment,maxAge=p.maxAttestationAgeMs;
  return async(q,w,rows)=>{
    try{
      if(!token(deployment)||!Number.isSafeInteger(maxAge)||maxAge<1||maxAge>86400000)return 'unavailable';
      const commitment=adminAuditEvidenceCommitment(w,rows);if(!commitment)return 'unavailable';
      const a=decode(await p.load(q,structuredClone(w)));
      if(!a||a.deployment!==deployment||a.fromMs!==w.fromMs||a.toMs!==w.toMs||
        a.policyDigest!==commitment.policyDigest||a.rowsDigest!==commitment.rowsDigest||a.rowCount!==commitment.rowCount||
        a.expiresAtMs-a.issuedAtMs>maxAge)return 'unavailable';
      const key=await p.resolveKey(q,a.keyId);
      if(!key||key.type!=='public'||key.asymmetricKeyType!=='ed25519'||
        !verify(null,adminAuditEvidenceMessage(a),key,Buffer.from(a.signature,'hex')))return 'unavailable';
      const clock=await q.one<{now_ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as now_ms');
      if(!clock||typeof clock.now_ms!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(clock.now_ms))return 'unavailable';
      const now=Number(clock.now_ms);
      if(!time(now)||now<a.issuedAtMs||now>=a.expiresAtMs)return 'unavailable';
      return a.coverage==='complete'&&a.writerProvenance&&a.historicalAttribution&&a.retentionVerified?'complete':'partial';
    }catch{return 'unavailable';}
  };
}
