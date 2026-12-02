import type {Db} from '../db/index.ts';
import {createAdminAuditEvidenceVerifier} from '../services/adminAuditEvidence.ts';
import {readAdminAuditMappedProjection} from '../services/adminAuditMappedProjection.ts';
import {createAuditPublicationContext,inspectAuditPublisher,type AuditPublicationOptions} from './adminAuditEvidencePublication.ts';
import type {AuditPublicationInput} from './adminAuditPublicationApproval.ts';

export interface AuditPublicationRegistrationOptions extends AuditPublicationOptions {approverRole:string}
export type AuditPublicationRegistrationResult=
  | {status:'registered';generation:string}
  | {status:'conflict'}
  | {status:'unavailable'};
const unavailable=():AuditPublicationRegistrationResult=>({status:'unavailable'});
const role=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);

export function createAuditApprovalContext(db:Db,o:AuditPublicationRegistrationOptions|null){
  if(!o||!role(o.approverRole)||o.approverRole===o.publisherRole)return null;
  const ctx=createAuditPublicationContext(db,o);
  return ctx?{trust:ctx.trust,publisher:ctx.login,approver:o.approverRole,database:ctx.database}:null;
}
/** Separate trusted offline approver connection, never publisher/runtime.
 * Independent source reconciliation and custody remain external requirements.
 * SQL stores only the exact independently approved payload, no activation.
 */
export function createAdminAuditPublicationRegistration(db:Db,o:AuditPublicationRegistrationOptions|null){
  const ctx=createAuditApprovalContext(db,o);if(!ctx)return null;
  const {trust,publisher,approver,database}=ctx;
  return async(input:AuditPublicationInput):Promise<AuditPublicationRegistrationResult>=>{
    try{
      const pinned=structuredClone(input);
      return await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read');
        await q.query('set local search_path = pg_catalog, public, pg_temp');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const first=await inspectAuditPublisher(q,approver,database,false);
        if(!first)return unavailable();
        const approved=trust.inspect(pinned,first.nowMs);
        if(!approved)return unavailable();
        const projection=await readAdminAuditMappedProjection(q,approved.window);
        if(projection.status!=='available')return unavailable();
        const verifier=createAdminAuditEvidenceVerifier({deployment:trust.deployment,maxAttestationAgeMs:trust.maxAttestationAgeMs,
          load:async()=>approved.attestation,resolveKey:async(_q,id)=>id===trust.keyId?trust.evidenceKey:null});
        if(await verifier(q,approved.window,projection.rows)!=='complete')return unavailable();
        const last=await inspectAuditPublisher(q,approver,database,false);
        if(!last||last.pid!==first.pid||last.nowMs<first.nowMs||!trust.inspect(pinned,last.nowMs))return unavailable();
        const row=await q.one<{approved_generation:string}>(
          'select approved_generation from public.admin_audit_register_publication($1,$2::uuid,$3::bigint,$4::name,$5,$6,$7::jsonb,$8::jsonb,$9::bigint)',
          [trust.deployment,trust.ownerId,approved.expectedGeneration,publisher,trust.keyId,trust.fingerprint,
            JSON.stringify(approved.window),JSON.stringify(approved.attestation),approved.expiresAtMs]);
        if(!row)return {status:'conflict'};
        if(row.approved_generation!==approved.expectedGeneration)throw Error('approval result rejected');
        return {status:'registered',generation:row.approved_generation};
      });
    }catch{return unavailable();}
  };
}
