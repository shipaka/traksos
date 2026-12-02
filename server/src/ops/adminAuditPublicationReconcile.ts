import type {Db} from '../db/index.ts';
import type {AuditPublicationInput} from './adminAuditPublicationApproval.ts';
import {createAuditPublicationContext,inspectAuditPublisher,type AuditPublicationOptions} from './adminAuditEvidencePublication.ts';

export type AuditPublicationReconcileResult=
  | {status:'current_match';generation:string}
  | {status:'unresolved'}
  | {status:'unavailable'};
const unavailable=():AuditPublicationReconcileResult=>({status:'unavailable'});
/** Read-only current-state reconciliation, not a historical commit receipt.
 * A later generation or missing/mismatched row is unresolved; never a retry
 * authorization. Requires the same still-current signed publication approval.
 */
export function createAdminAuditPublicationReconcile(db:Db,o:AuditPublicationOptions|null){
  const ctx=createAuditPublicationContext(db,o);if(!ctx)return null;
  const {trust,login,database}=ctx;
  return async(input:AuditPublicationInput):Promise<AuditPublicationReconcileResult>=>{
    try{
      const pinned=structuredClone(input);
      return await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read read only');
        await q.query('set local search_path = pg_catalog, pg_temp');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const first=await inspectAuditPublisher(q,login,database,true);
        if(!first)return unavailable();
        const approved=trust.inspect(pinned,first.nowMs);
        if(!approved)return unavailable();
        const row=await q.one<{matches:boolean}>(
          'select matches from public.admin_audit_publication_current($1,$2::uuid,$3::bigint,$4,$5,$6::jsonb,$7::jsonb,$8::bigint)',
          [trust.deployment,trust.ownerId,approved.nextGeneration,trust.keyId,trust.fingerprint,
            JSON.stringify(approved.window),JSON.stringify(approved.attestation),approved.expiresAtMs]);
        if(!row||typeof row.matches!=='boolean')return unavailable();
        const last=await inspectAuditPublisher(q,login,database,true);
        if(!last||last.pid!==first.pid||last.nowMs<first.nowMs||!trust.inspect(pinned,last.nowMs))return unavailable();
        return row.matches?{status:'current_match',generation:approved.nextGeneration}:{status:'unresolved'};
      });
    }catch{return unavailable();}
  };
}
