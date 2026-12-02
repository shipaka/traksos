import {createHash,createPublicKey,verify,type KeyObject} from 'node:crypto';
import {auditCategories} from '../domain/adminAuditSignals.ts';
import type {AuditWindow} from '../services/adminAuditSnapshot.ts';
import {adminAuditEvidenceCommitment,adminAuditEvidenceMessage,type AuditEvidenceAttestation} from '../services/adminAuditEvidence.ts';
import {auditKeyFingerprint,auditTime,auditToken} from './adminAuditSourceProof.ts';

const digest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export const publicationGeneration=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<9223372036854775807n;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v:unknown,keys:readonly string[])=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v),'utf8').digest('hex');
const attestationKeys=['schema','deployment','keyId','fromMs','toMs','policyDigest','rowsDigest','rowCount','issuedAtMs','expiresAtMs',
  'coverage','writerProvenance','historicalAttribution','retentionVerified','signature'] as const;
const approvalKeys=['schema','deployment','ownerId','expectedGeneration','approvalKeyId','evidenceDigest','issuedAtMs','expiresAtMs','signature'] as const;
export type AuditPublicationApproval={
  schema:'admin-audit-publication-approval-v1';deployment:string;ownerId:string;expectedGeneration:string;
  approvalKeyId:string;evidenceDigest:string;issuedAtMs:number;expiresAtMs:number;signature:string;
};
export interface AuditPublicationInput {window:AuditWindow;attestation:AuditEvidenceAttestation;approval:AuditPublicationApproval}
export interface AuditPublicationTrust {
  deployment:string;ownerId:string;keyId:string;evidenceKey:KeyObject;approvalKeyId:string;approvalKey:KeyObject;
  maxAttestationAgeMs:number;maxApprovalAgeMs:number;
}
export function adminAuditPublicationApprovalMessage(a:Omit<AuditPublicationApproval,'signature'>):Buffer{
  return Buffer.from(JSON.stringify(['traksos.admin.audit.publish-disabled.v1',a.schema,a.deployment,a.ownerId,
    a.expectedGeneration,a.approvalKeyId,a.evidenceDigest,a.issuedAtMs,a.expiresAtMs]),'utf8');
}
export function adminAuditPublicationDigest(w:AuditWindow,a:AuditEvidenceAttestation):string|null{
  try{
    if(!exact(w,['fromMs','toMs','policy'])||!exact(w.policy,['revision','windowMs','thresholds'])||
      !exact(w.policy.thresholds,auditCategories)||!auditCategories.every(k=>exact(w.policy.thresholds[k],['warning','critical']))||
      !exact(a,attestationKeys))return null;
    const c=adminAuditEvidenceCommitment(w,[]);
    if(!c||a.schema!=='admin-audit-evidence-v1'||!auditToken(a.deployment)||!auditToken(a.keyId)||
      a.fromMs!==w.fromMs||a.toMs!==w.toMs||a.policyDigest!==c.policyDigest||!digest(a.rowsDigest)||
      !Number.isSafeInteger(a.rowCount)||a.rowCount<0||a.rowCount>20000||
      !auditTime(a.issuedAtMs)||!auditTime(a.expiresAtMs)||a.issuedAtMs<a.toMs||a.expiresAtMs<=a.issuedAtMs||
      a.coverage!=='complete'||a.writerProvenance!==true||a.historicalAttribution!==true||a.retentionVerified!==true||
      typeof a.signature!=='string'||!/^[0-9a-f]{128}$/.test(a.signature))return null;
    return hash(['admin-audit-publication-evidence-v1',c.policyDigest,adminAuditEvidenceMessage(a).toString('hex'),a.signature]);
  }catch{return null;}
}
export function createAdminAuditPublicationTrust(o:AuditPublicationTrust){
  try{
    if(!o||!auditToken(o.deployment)||!uuid(o.ownerId)||!auditToken(o.keyId)||!auditToken(o.approvalKeyId)||
      o.keyId===o.approvalKeyId||![o.maxAttestationAgeMs,o.maxApprovalAgeMs].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=86400000))return null;
    const copy=(k:KeyObject)=>{
      if(k.type!=='public'||k.asymmetricKeyType!=='ed25519')throw Error('wrong public key');
      return createPublicKey({key:k.export({type:'spki',format:'der'}),type:'spki',format:'der'});
    };
    const evidenceKey=copy(o.evidenceKey),approvalKey=copy(o.approvalKey);
    const fingerprint=auditKeyFingerprint(evidenceKey);
    if(fingerprint===auditKeyFingerprint(approvalKey))return null;
    const {deployment,ownerId,keyId,approvalKeyId,maxAttestationAgeMs,maxApprovalAgeMs}=o;
    function inspect(input:AuditPublicationInput,now:number){
      try{
        if(!auditTime(now)||!exact(input,['window','attestation','approval']))return null;
        const {window:w,attestation:a,approval:p}=structuredClone(input);
        const evidenceDigest=adminAuditPublicationDigest(w,a);
        if(!evidenceDigest||!exact(p,approvalKeys)||p.schema!=='admin-audit-publication-approval-v1'||
          p.deployment!==deployment||p.ownerId!==ownerId||p.approvalKeyId!==approvalKeyId||
          !publicationGeneration(p.expectedGeneration)||p.evidenceDigest!==evidenceDigest||
          a.deployment!==deployment||a.keyId!==keyId||a.issuedAtMs>now||a.expiresAtMs<=now||
          a.expiresAtMs-a.issuedAtMs>maxAttestationAgeMs||
          !auditTime(p.issuedAtMs)||!auditTime(p.expiresAtMs)||p.issuedAtMs<a.issuedAtMs||p.issuedAtMs>now||
          p.expiresAtMs<=now||p.expiresAtMs-p.issuedAtMs>maxApprovalAgeMs||
          typeof p.signature!=='string'||!/^[0-9a-f]{128}$/.test(p.signature)||
          !verify(null,adminAuditEvidenceMessage(a),evidenceKey,Buffer.from(a.signature,'hex'))||
          !verify(null,adminAuditPublicationApprovalMessage(p),approvalKey,Buffer.from(p.signature,'hex')))return null;
        const expiresAtMs=Math.min(a.expiresAtMs,p.expiresAtMs);
        return {window:w,attestation:a,expectedGeneration:p.expectedGeneration,
          nextGeneration:(BigInt(p.expectedGeneration)+1n).toString(),expiresAtMs,evidenceDigest};
      }catch{return null;}
    }
    return {deployment,ownerId,keyId,evidenceKey,fingerprint,maxAttestationAgeMs,inspect};
  }catch{return null;}
}
