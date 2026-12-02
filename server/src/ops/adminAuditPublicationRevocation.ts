import type {Db} from '../db/index.ts';
import {inspectAuditPublisher} from './adminAuditEvidencePublication.ts';
import {publicationGeneration} from './adminAuditPublicationApproval.ts';
import {createAuditApprovalContext,type AuditPublicationRegistrationOptions} from './adminAuditPublicationRegistration.ts';

export type AuditPublicationRevocationResult=
  | {status:'revoked';generation:string}
  | {status:'conflict'}
  | {status:'unavailable'};
const unavailable=():AuditPublicationRevocationResult=>({status:'unavailable'});
/** Deny-only. Revokes the pending approval even when evidence has expired;
 * never re-enables it, changes control state or claims to undo publication.
 * Only the original authenticated approver can revoke via this adapter.
 * Independent binding disable and emergency control revocation stay separate.
 */
export function createAdminAuditPublicationRevocation(db:Db,o:AuditPublicationRegistrationOptions|null){
  const ctx=createAuditApprovalContext(db,o);if(!ctx)return null;
  const {trust,approver,database}=ctx;
  return async(generation:string):Promise<AuditPublicationRevocationResult>=>{
    if(!publicationGeneration(generation))return unavailable();
    try{
      return await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read');
        await q.query('set local search_path = pg_catalog, pg_temp');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const session=await inspectAuditPublisher(q,approver,database,false);
        if(!session)return unavailable();
        const row=await q.one<{revoked_generation:string}>(
          'select revoked_generation from public.admin_audit_revoke_publication($1,$2::uuid,$3::bigint)',
          [trust.deployment,trust.ownerId,generation]);
        if(!row)return {status:'conflict'};
        if(row.revoked_generation!==generation)throw Error('revocation result rejected');
        return {status:'revoked',generation};
      });
    }catch{return unavailable();}
  };
}
