import {createHash,createPublicKey,verify} from 'node:crypto';

// Reference licensing core; not yet registered in subscription routes.
// A database transaction must consume a challenge once, check account state
// and update the one active binding. A copied serial alone grants nothing.
export type MiniTier='PERSONAL'|'PROFESSIONAL';
export type MiniEntitlement='READ_CODES'|'CORE_OFFLINE_REFERENCE'|'PARAMETERS'|'OWN_HISTORY'|'SHARE_OWN_REPORT'|'EXTENDED_GUIDANCE'|'OPTIONAL_OFFLINE_GUIDANCE'|'REQUEST_OTHER_HISTORY'|'COMPARE_SESSIONS'|'AGGREGATE_TRENDS';
const common:ReadonlyArray<MiniEntitlement>=['READ_CODES','CORE_OFFLINE_REFERENCE','PARAMETERS','OWN_HISTORY','SHARE_OWN_REPORT'];
const professional:ReadonlyArray<MiniEntitlement>=['EXTENDED_GUIDANCE','OPTIONAL_OFFLINE_GUIDANCE','REQUEST_OTHER_HISTORY','COMPARE_SESSIONS','AGGREGATE_TRENDS'];
export function miniHasEntitlement(tier:MiniTier,feature:MiniEntitlement):boolean{
 return common.includes(feature)||(tier==='PROFESSIONAL'&&professional.includes(feature));
}
// Entitlement never supplies vehicle ACL, technical capability or authorization for write/clear.
export type MiniBindingDecision='DENY'|'BIND_FIRST'|'SAME_DEVICE'|'RECOVERY_REQUIRED';
export function miniBindingDecision(input:{active:boolean,proofVerified:boolean,existingFingerprint:string|null,candidateFingerprint:string}):MiniBindingDecision{
 if(!input.active||!input.proofVerified||! /^[0-9a-f]{64}$/.test(input.candidateFingerprint))return 'DENY';
 if(input.existingFingerprint===null)return 'BIND_FIRST';
 return input.existingFingerprint===input.candidateFingerprint?'SAME_DEVICE':'RECOVERY_REQUIRED';
}
export type MiniDeviceChallenge={accountId:string,challengeId:string,nonce:string,purpose:'ACTIVATE'|'RENEW'|'RECOVER'|'FIELD_REFERENCE',expiresAt:number};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function strictB64url(s:string,max:number):Buffer|null{
 if(s.length===0||s.length>max||! /^[A-Za-z0-9_-]+$/.test(s))return null;
 const b=Buffer.from(s,'base64url');
 return b.toString('base64url')===s?b:null;
}
export function miniLicenseChallengeBytes(c:MiniDeviceChallenge,fingerprint:string):Buffer{
 if(!uuid.test(c.accountId)||!uuid.test(c.challengeId)||! /^[0-9a-f]{64}$/.test(c.nonce)||
  !['ACTIVATE','RENEW','RECOVER','FIELD_REFERENCE'].includes(c.purpose)||!Number.isSafeInteger(c.expiresAt)||c.expiresAt<=0||! /^[0-9a-f]{64}$/.test(fingerprint))throw Error('Invalid challenge');
 return Buffer.from(['TRAKSOS-MINI-LICENSE-V1',c.accountId,c.challengeId,c.nonce,c.purpose,String(c.expiresAt),fingerprint].join('\n'),'ascii');
}
// SPKI DER public key, base64url; ECDSA SHA256 DER signature.
// This establishes possession of the key, not hardware attestation or
// ownership. Server challenge must be fresh, unconsumed and account-bound.
export function verifyMiniDeviceProof(c:MiniDeviceChallenge,publicSpki:string,signature:string,now:number):string|null{
 if(!Number.isSafeInteger(now)||now<0||now>=c.expiresAt||c.expiresAt-now>5*60000)return null;
 try{
  const der=strictB64url(publicSpki,256),sig=strictB64url(signature,128);
  if(!der||!sig)return null;
  const pub=createPublicKey({key:der,format:'der',type:'spki'});
  if(pub.asymmetricKeyType!=='ec'||pub.asymmetricKeyDetails?.namedCurve!=='prime256v1')return null;
  const canonical=pub.export({type:'spki',format:'der'});
  if(!canonical.equals(der))return null;
  const fingerprint=createHash('sha256').update(canonical).digest('hex');
  return verify('sha256',miniLicenseChallengeBytes(c,fingerprint),pub,sig)?fingerprint:null;
 }catch{return null;}
}
