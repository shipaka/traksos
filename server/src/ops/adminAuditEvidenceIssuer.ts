import {createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import type {AuditObservation} from '../domain/adminAuditSignals.ts';
import type {AuditWindow} from '../services/adminAuditSnapshot.ts';
import {adminAuditEvidenceCommitment,adminAuditEvidenceMessage,type AuditEvidenceAttestation} from '../services/adminAuditEvidence.ts';
import {auditKeyFingerprint,auditTime,auditToken,createAdminAuditSourceVerifier,type AuditSourcePins} from './adminAuditSourceProof.ts';

export interface AuditEvidenceIssuerOptions{
  enabled:boolean;sandbox:boolean;deployment:string;keyId:string;signingKey:KeyObject;
  sourcePins:AuditSourcePins;maxProofAgeMs:number;maxAttestationAgeMs:number;
}
export interface AuditIssueInput{
  window:AuditWindow;rows:readonly AuditObservation[];proofs:unknown;nowMs:number;
}
export type AuditIssueResult={status:'issued';attestation:AuditEvidenceAttestation}|{status:'unavailable'};
const unavailable=():AuditIssueResult=>({status:'unavailable'});
/** Isolated offline signer. Never import into runtime routing or use a
 * runtime secret. Positive issuance requires all independent proofs, including
 * empty windows. The source signatures are not regenerated from audit_log.
 */
export function createAdminAuditEvidenceIssuer(o:AuditEvidenceIssuerOptions|null){
  try{
    if(!o||o.enabled!==true||o.sandbox!==false||!auditToken(o.deployment)||!auditToken(o.keyId)||
      !Number.isSafeInteger(o.maxAttestationAgeMs)||o.maxAttestationAgeMs<1||o.maxAttestationAgeMs>86400000||
      o.signingKey.type!=='private'||o.signingKey.asymmetricKeyType!=='ed25519')return null;
    const {deployment,keyId,maxAttestationAgeMs,signingKey}=o;
    if(Object.values(o.sourcePins).some(p=>p?.keyId===keyId))return null;
    const publicKey=createPublicKey(signingKey);
    const checkProofs=createAdminAuditSourceVerifier({deployment,pins:o.sourcePins,
      issuerFingerprint:auditKeyFingerprint(publicKey),maxProofAgeMs:o.maxProofAgeMs});
    if(!checkProofs)return null;
    return (input:AuditIssueInput):AuditIssueResult=>{
      try{
        if(!input||!auditTime(input.nowMs)||!input.window||input.nowMs<input.window.toMs)return unavailable();
        const w=structuredClone(input.window),rows=structuredClone(input.rows),proofs=structuredClone(input.proofs);
        const c=adminAuditEvidenceCommitment(w,rows);if(!c)return unavailable();
        const proof=checkProofs(w,c,proofs,input.nowMs);if(!proof)return unavailable();
        const expiry=Math.min(input.nowMs+maxAttestationAgeMs,proof.expiresAtMs);
        if(!auditTime(expiry)||expiry<=input.nowMs)return unavailable();
        const a:Omit<AuditEvidenceAttestation,'signature'>={
          schema:'admin-audit-evidence-v1',deployment,keyId,fromMs:w.fromMs,toMs:w.toMs,...c,
          issuedAtMs:input.nowMs,expiresAtMs:expiry,coverage:'complete',
          writerProvenance:true,historicalAttribution:true,retentionVerified:true
        };
        const message=adminAuditEvidenceMessage(a),signature=sign(null,message,signingKey);
        if(signature.length!==64||!verify(null,message,publicKey,signature))return unavailable();
        return {status:'issued',attestation:{...a,signature:signature.toString('hex')}};
      }catch{return unavailable();}
    };
  }catch{return null;}
}
