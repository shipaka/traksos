import type { Queryable } from '../db/index.ts';
import { counterpartyKeyFingerprint } from './counterpartyCurrentAuthority.ts';
import type { InvoiceApprovalConfig, SignedInvoiceGrantDecision } from './counterpartyInvoiceGrantApproval.ts';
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
       !epoch(d.authorityEpoch)||!(d.action==='issue'||d.action==='revoke'))return false;
    const row=await q.one<{deployment:string;authorityId:string;keyFingerprint:string;scopeId:string;action:string;epoch:string}>(`
      select deployment,authority_id as "authorityId",key_fingerprint as "keyFingerprint",
        scope_id::text as "scopeId",action,authority_epoch::text as epoch
      from counterparty_grant_approval_authorities
      where deployment=$1 and scope_id=$2::uuid and action=$3
        and authority_id=$4 and key_fingerprint=$5 and authority_epoch=$6::bigint
        and enabled and valid_from <= $7::timestamptz
        and valid_until >= $8::timestamptz
        and valid_from <= clock_timestamp() and valid_until > clock_timestamp()
      for share
    `,[deployment,d.scopeId,d.action,d.authorityId,fingerprint,d.authorityEpoch,d.issuedAt,d.expiresAt]);
    return !!row&&row.deployment===deployment&&row.scopeId===d.scopeId&&row.action===d.action&&
      row.authorityId===d.authorityId&&row.keyFingerprint===fingerprint&&row.epoch===d.authorityEpoch;
  };
}
