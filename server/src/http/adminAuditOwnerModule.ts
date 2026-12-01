import type {Db} from '../db/index.ts';
import type {Router} from './router.ts';
import {ADMIN_AUDIT_SIGNAL_PATH} from './adminAuditSignalRoutes.ts';
import {AUDIT_OWNER_GRANT_PATH,AUDIT_OWNER_BOUND_READ_PATH,registerAdminAuditOwnerGrantRoutes} from './adminAuditOwnerGrantRoutes.ts';
import {createAdminAuditOwnerAuthority,type AuditOwnerAuthorityPorts} from '../services/adminAuditOwnerAuthority.ts';
import {createAdminAuditOwnerBudget,type AdminAuditOwnerBudgetPolicy} from '../services/adminAuditOwnerBudget.ts';
import {createAdminAuditEvidenceVerifier,type AuditEvidencePorts} from '../services/adminAuditEvidence.ts';

export interface AdminAuditOwnerModuleOptions{
  enabled:boolean;sandbox:boolean;
  grantKey:Buffer;
  budget:AdminAuditOwnerBudgetPolicy;
  evidence:AuditEvidencePorts;
  readPolicy:AuditOwnerAuthorityPorts['readPolicy'];
  nowMs:()=>number;
}
export type AdminAuditOwnerModuleResult='registered'|'disabled'|'invalid_configuration'|'route_conflict';
function validLimits(l:{owner:number;global:number}|undefined){
  return !!l&&Number.isSafeInteger(l.owner)&&Number.isSafeInteger(l.global)&&l.owner>=1&&l.global>=l.owner&&l.global<=120;
}
/** Explicit server composition candidate; no app mount or default credentials.
 * Caller must establish protected configuration, independent evidence, durable
 * epoch rotation, database privileges/migrations and gateway admission first.
 */
export function registerAdminAuditOwnerModule(router:Router,db:Db,o:AdminAuditOwnerModuleOptions|null=null):AdminAuditOwnerModuleResult{
  if(!o||o.enabled!==true)return 'disabled';
  if(o.sandbox!==false||db.driver!=='pg'||!Buffer.isBuffer(o.grantKey)||o.grantKey.length!==32||
    o.grantKey.every(byte=>byte===0)||!validLimits(o.budget?.grant)||!validLimits(o.budget?.read)||
    typeof o.readPolicy!=='function'||typeof o.nowMs!=='function'||!o.evidence||
    typeof o.evidence.deployment!=='string'||!/^[A-Za-z0-9._:-]{1,120}$/.test(o.evidence.deployment)||
    !Number.isSafeInteger(o.evidence.maxAttestationAgeMs)||o.evidence.maxAttestationAgeMs<1||o.evidence.maxAttestationAgeMs>86400000||
    typeof o.evidence.load!=='function'||typeof o.evidence.resolveKey!=='function')return 'invalid_configuration';
  // Never mount the older unbound GET or a duplicate pair. Check first so
  // an existing wildcard route cannot silently shadow this feature.
  if(router.match('GET',ADMIN_AUDIT_SIGNAL_PATH)||router.match('GET',AUDIT_OWNER_GRANT_PATH)||
    router.match('POST',AUDIT_OWNER_BOUND_READ_PATH))return 'route_conflict';
  const evidence=createAdminAuditEvidenceVerifier({...o.evidence});
  const authority=createAdminAuditOwnerAuthority(db,{readPolicy:o.readPolicy,verifyEvidence:evidence});
  const budget=createAdminAuditOwnerBudget(db,o.budget);
  registerAdminAuditOwnerGrantRoutes(router,{db,grantKey:Buffer.from(o.grantKey),nowMs:o.nowMs,...authority,...budget},true);
  return 'registered';
}
