import type { Queryable } from '../db/index.ts';
import { counterpartyKeyFingerprint } from './counterpartyCurrentAuthority.ts';
import type { InvoiceApprovalConfig } from './counterpartyInvoiceGrantApproval.ts';
import type { KeyObject } from 'node:crypto';

type Check=InvoiceApprovalConfig['authorizeCurrent'];
export interface InvoiceApprovalAuthorityPolicy {
  enabled:true;
  deployment:string;
  approvalPublicKey:KeyObject;
  // Explicit inventory from the same trusted composition, including BOTH
  // evidence exporter and current-evidence authority keys. No default list.
  evidencePublicKeys:readonly KeyObject[];
}
const deploymentPattern=/^[A-Za-z0-9._:-]{1,120}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const epoch=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const deny:Check=async()=>false;
const instant=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v;

/** Read the narrow independent decision-authority policy, not the application
 * role or a source's self-assertion. The caller must pass the same transaction
 * that consumes the signed decision and applies the grant CAS. Policy rows
 * must be provisioned by a separate protected control-plane owner.
 */
export function createPgInvoiceApprovalAuthority(policy:InvoiceApprovalAuthorityPolicy|{enabled:false}|undefined):Check{
  if(policy?.enabled!==true)return deny;
  if(!deploymentPattern.test(policy.deployment)||!Array.isArray(policy.evidencePublicKeys)||
      !policy.evidencePublicKeys.length||policy.evidencePublicKeys.length>512)
    throw Error('Invalid invoice approval authority policy');
  const deployment=policy.deployment, fingerprint=counterpartyKeyFingerprint(policy.approvalPublicKey);
  const evidenceFingerprints=new Set(policy.evidencePublicKeys.map(counterpartyKeyFingerprint));
  if(evidenceFingerprints.has(fingerprint))throw Error('Approval and evidence keys must be separate');
  return async(q,d)=>{
    if(!d||d.deployment!==deployment||d.keyFingerprint!==fingerprint||
       !deploymentPattern.test(d.authorityId)||!uuid.test(d.scopeId)||
       !epoch(d.authorityEpoch)||!(d.action==='issue'||d.action==='revoke')||
       !instant(d.issuedAt)||!instant(d.expiresAt)||Date.parse(d.expiresAt)<=Date.parse(d.issuedAt)||
       Date.parse(d.expiresAt)-Date.parse(d.issuedAt)>60000)return false;
    const row=await q.one<{deployment:string;authorityId:string;keyFingerprint:string;scopeId:string;action:string;epoch:string}>(`
      select deployment,authority_id as "authorityId",key_fingerprint as "keyFingerprint",
        scope_id::text as "scopeId",action,authority_epoch::text as epoch
      from traksos_finance_guard.lock_invoice_approval_authority(
        $1::text,$2::uuid,$3::text,$4::text,$5::text,$6::bigint,$7::timestamptz,$8::timestamptz)
    `,[deployment,d.scopeId,d.action,d.authorityId,fingerprint,d.authorityEpoch,d.issuedAt,d.expiresAt]);
    return !!row&&row.deployment===deployment&&row.scopeId===d.scopeId&&row.action===d.action&&
      row.authorityId===d.authorityId&&row.keyFingerprint===fingerprint&&row.epoch===d.authorityEpoch;
  };
}
