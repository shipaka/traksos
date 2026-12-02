import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {OwnerScope} from '../http/adminAuditSignalRoutes.ts';
export const ADMIN_AUDIT_GRANT_TTL_MS=15_000;
const validTime=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const validKey=(key:Buffer)=>Buffer.isBuffer(key)&&key.length===32;
function digest(key:Buffer,scope:OwnerScope,issued:number,nonce:string){
  return createHmac('sha256',key).update(JSON.stringify(['traksos.admin.audit.grant.v1',scope.ownerId,
    scope.sessionHash,scope.authorityEpoch,scope.policyRevision,scope.fromMs,scope.toMs,issued,nonce])).digest();
}
// Scope fields stay server-side; this is a binding proof, not an authentication token.
export function issueAdminAuditOwnerGrant(key:Buffer,scope:OwnerScope,now:number):string|null{
  if(!validKey(key)||!validTime(now)||scope.toMs>now)return null;
  const nonce=randomBytes(16).toString('hex');
  return ['g1',now,nonce,digest(key,scope,now,nonce).toString('hex')].join('.');
}
export function verifyAdminAuditOwnerGrant(key:Buffer,scope:OwnerScope,proof:unknown,now:number):boolean{
  if(!validKey(key)||!validTime(now)||typeof proof!=='string'||proof.length>120)return false;
  const match=/^g1\.(0|[1-9][0-9]{0,15})\.([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(proof);
  if(!match)return false;
  const issued=Number(match[1]);
  if(!validTime(issued)||issued<scope.toMs||now<issued||now-issued>=ADMIN_AUDIT_GRANT_TTL_MS)return false;
  return timingSafeEqual(digest(key,scope,issued,match[2]),Buffer.from(match[3],'hex'));
}
