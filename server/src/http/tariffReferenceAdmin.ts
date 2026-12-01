import {forbidden,type AuthUser,type AuthedCtx,type Router} from './router.ts';
import type {TariffReferenceTrust} from '../domain/signedTariffReference.ts';
import type {TariffReferenceAuditService} from '../services/tariffReferenceAudit.ts';

// Only the server composition can supply this source. Nothing comes from HTTP input.
export type TariffReferenceSource=()=>Promise<{envelope:unknown;trust:TariffReferenceTrust|null}|null>;
type AuditReader=Pick<TariffReferenceAuditService,'report'>;
export async function readTariffReferenceAdmin(user:AuthUser|null,reader:AuditReader,source?:TariffReferenceSource){
  if(!user||user.status!=='active'||!user.roles.includes('admin'))throw forbidden();
  if(!source)return {state:'disabled' as const};
  const supplied=await source();
  if(!supplied)return {state:'unconfigured' as const};
  const report=await reader.report(supplied.envelope,supplied.trust);
  if(report.comparison===null)return {state:report.referenceStatus};
  // Explicit projection; never pass the signed payload, signing key or arbitrary reference text to the UI.
  const counts={matching:0,different:0,current_unknown:0,reference_unknown:0};
  for(const row of report.comparison.rows)counts[row.status]++;
  return {state:'verified' as const,asOf:report.asOf,effectiveAt:report.effectiveAt,expiresAt:report.expiresAt,
    consistency:report.consistency,coverage:'selected_rules_only' as const,counts,
    differences:report.comparison.rows.filter(x=>x.status!=='matching').map(x=>({id:x.id,status:x.status})),
    offerBindings:report.offerBindings.map(x=>({audience:x.audience,status:x.status,externalContent:x.externalContent})),
    taxCoverage:'not_assessed' as const,legalValidity:'not_assessed' as const};
}
export function registerTariffReferenceAdmin(r:Router,reader:AuditReader,source?:TariffReferenceSource){
  // Router authenticates current DB session, status and staff allowlist before this handler.
  r.get('/api/admin/offers/reference-audit',['admin'],(c:AuthedCtx)=>readTariffReferenceAdmin(c.user,reader,source));
}
