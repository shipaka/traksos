import {createHash,createPublicKey,verify,type KeyObject} from 'node:crypto';
import type {AuditWindow} from '../services/adminAuditSnapshot.ts';
import {adminAuditEvidenceCommitment} from '../services/adminAuditEvidence.ts';

export const auditProofPurposes=['writer_provenance','historical_attribution','retention_completeness'] as const;
export type AuditProofPurpose=typeof auditProofPurposes[number];
export type AuditSourceProof={
  schema:'admin-audit-source-proof-v1';purpose:AuditProofPurpose;deployment:string;keyId:string;
  fromMs:number;toMs:number;policyDigest:string;rowsDigest:string;rowCount:number;
  sourceRevision:string;issuedAtMs:number;expiresAtMs:number;outcome:'confirmed';signature:string;
};
export type AuditSourcePins=Record<AuditProofPurpose,{keyId:string;publicKey:KeyObject}>;
type Commitment=NonNullable<ReturnType<typeof adminAuditEvidenceCommitment>>;
export const auditToken=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,120}$/.test(v);
export const auditTime=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const keys=['schema','purpose','deployment','keyId','fromMs','toMs','policyDigest','rowsDigest','rowCount',
  'sourceRevision','issuedAtMs','expiresAtMs','outcome','signature'] as const;
export function auditKeyFingerprint(key:KeyObject):string{
  return createHash('sha256').update(key.export({type:'spki',format:'der'}) as Buffer).digest('hex');
}
export function adminAuditSourceProofMessage(p:Omit<AuditSourceProof,'signature'>):Buffer{
  return Buffer.from(JSON.stringify(['traksos.admin.audit.source-proof.v1',p.schema,p.purpose,p.deployment,p.keyId,
    p.fromMs,p.toMs,p.policyDigest,p.rowsDigest,p.rowCount,p.sourceRevision,p.issuedAtMs,p.expiresAtMs,p.outcome]),'utf8');
}
function decode(x:unknown):AuditSourceProof|null{
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.getPrototypeOf(x)!==Object.prototype||
    Object.keys(x).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(x,k)))return null;
  const p=x as AuditSourceProof;
  if(p.schema!=='admin-audit-source-proof-v1'||!auditProofPurposes.includes(p.purpose)||
    !auditToken(p.deployment)||!auditToken(p.keyId)||!auditToken(p.sourceRevision)||
    !auditTime(p.fromMs)||!auditTime(p.toMs)||p.fromMs>=p.toMs||!digest(p.policyDigest)||!digest(p.rowsDigest)||
    !Number.isSafeInteger(p.rowCount)||p.rowCount<0||p.rowCount>20000||
    !auditTime(p.issuedAtMs)||!auditTime(p.expiresAtMs)||p.issuedAtMs<p.toMs||p.expiresAtMs<=p.issuedAtMs||
    p.outcome!=='confirmed'||typeof p.signature!=='string'||!/^[0-9a-f]{128}$/.test(p.signature))return null;
  return {...p};
}
/** Pin exactly three independently provisioned keys, all distinct from the final signer.
 * No signing, source access, or default approvals in this module.
 */
export function createAdminAuditSourceVerifier(o:{deployment:string;pins:AuditSourcePins;
  issuerFingerprint:string;maxProofAgeMs:number}){
  try{
    if(!auditToken(o.deployment)||!digest(o.issuerFingerprint)||!Number.isSafeInteger(o.maxProofAgeMs)||
      o.maxProofAgeMs<1||o.maxProofAgeMs>86400000||!o.pins||
      Object.keys(o.pins).length!==auditProofPurposes.length)return null;
    const {deployment,maxProofAgeMs}=o;
    const ids=new Set<string>(),fingerprints=new Set([o.issuerFingerprint]);
    const pins=new Map<AuditProofPurpose,{keyId:string;key:KeyObject}>();
    for(const purpose of auditProofPurposes){
      const pin=o.pins[purpose];
      if(!pin||!auditToken(pin.keyId)||ids.has(pin.keyId)||pin.publicKey.type!=='public'||
        pin.publicKey.asymmetricKeyType!=='ed25519')return null;
      const der=pin.publicKey.export({type:'spki',format:'der'}) as Buffer;
      const key=createPublicKey({key:der,type:'spki',format:'der'}),fingerprint=auditKeyFingerprint(key);
      if(fingerprints.has(fingerprint))return null;
      ids.add(pin.keyId);fingerprints.add(fingerprint);pins.set(purpose,{keyId:pin.keyId,key});
    }
    return (w:AuditWindow,c:Commitment,proofs:unknown,now:number):{expiresAtMs:number}|null=>{
      try{
        if(!auditTime(now)||!Array.isArray(proofs)||proofs.length!==auditProofPurposes.length)return null;
        const seen=new Set<AuditProofPurpose>();let expiry=Number.MAX_SAFE_INTEGER;
        for(const input of proofs){
          const p=decode(input);if(!p||seen.has(p.purpose))return null;
          const pin=pins.get(p.purpose);
          if(!pin||pin.keyId!==p.keyId||p.deployment!==deployment||p.fromMs!==w.fromMs||p.toMs!==w.toMs||
            p.policyDigest!==c.policyDigest||p.rowsDigest!==c.rowsDigest||p.rowCount!==c.rowCount||
            p.issuedAtMs>now||p.expiresAtMs<=now||p.expiresAtMs-p.issuedAtMs>maxProofAgeMs||
            !verify(null,adminAuditSourceProofMessage(p),pin.key,Buffer.from(p.signature,'hex')))return null;
          seen.add(p.purpose);expiry=Math.min(expiry,p.expiresAtMs);
        }
        return seen.size===auditProofPurposes.length?{expiresAtMs:expiry}:null;
      }catch{return null;}
    };
  }catch{return null;}
}
