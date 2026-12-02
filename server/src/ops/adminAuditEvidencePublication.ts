import type {Db,Queryable} from '../db/index.ts';
import {createAdminAuditEvidenceVerifier} from '../services/adminAuditEvidence.ts';
import {readAdminAuditMappedProjection} from '../services/adminAuditMappedProjection.ts';
import {auditTime} from './adminAuditSourceProof.ts';
import {createAdminAuditPublicationTrust,type AuditPublicationTrust,type AuditPublicationInput} from './adminAuditPublicationApproval.ts';

export interface AuditPublicationOptions extends AuditPublicationTrust {
  enabled:boolean;sandbox:boolean;publisherRole:string;expectedDatabase:string;
}
export type AuditPublicationResult={status:'published_disabled';generation:string}|{status:'conflict'}|{status:'unavailable'};
const unavailable=():AuditPublicationResult=>({status:'unavailable'});
const role=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
export function createAuditPublicationContext(db:Db,o:AuditPublicationOptions|null){
  if(!o||db.driver!=='pg'||o.enabled!==true||o.sandbox!==false||!role(o.publisherRole)||
    !role(o.expectedDatabase)||o.expectedDatabase.includes('sandbox'))return null;
  const trust=createAdminAuditPublicationTrust(o);if(!trust)return null;
  return {trust,login:o.publisherRole,database:o.expectedDatabase};
}
interface Connection {login:string;effective:string;db:string;primary:boolean;read_only:string;isolation:string;backend_pid:number;now_ms:string}
export async function inspectAuditPublisher(q:Queryable,login:string,database:string,readOnly:boolean){
  const c=await q.one<Connection>(
    `select session_user::text as login,current_user::text as effective,current_database()::text as db,
      not pg_is_in_recovery() as primary,current_setting('transaction_read_only') as read_only,
      current_setting('transaction_isolation') as isolation,pg_backend_pid() as backend_pid,
      floor(extract(epoch from clock_timestamp())*1000)::bigint::text as now_ms`);
  if(!c||c.login!==login||c.effective!==login||c.db!==database||c.primary!==true||
    c.read_only!==(readOnly?'on':'off')||c.isolation!=='repeatable read'||
    !Number.isSafeInteger(c.backend_pid)||c.backend_pid<=0||
    typeof c.now_ms!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(c.now_ms))return null;
  const nowMs=Number(c.now_ms);return auditTime(nowMs)?{pid:c.backend_pid,nowMs}:null;
}
/** Offline-only adapter. SQL candidate is not an active migration.
 * Never enables, restores or rotates keys. Ambiguous commits are unavailable;
 * callers must not automatically retry (including after a conflict).
 */
export function createAdminAuditEvidencePublication(db:Db,o:AuditPublicationOptions|null){
  const ctx=createAuditPublicationContext(db,o);if(!ctx)return null;
  const {trust,login,database}=ctx;
  return async(input:AuditPublicationInput):Promise<AuditPublicationResult>=>{
    try{
      const pinned=structuredClone(input);
      return await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read');
        await q.query('set local search_path = pg_catalog, public, pg_temp');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const first=await inspectAuditPublisher(q,login,database,false);
        if(!first)return unavailable();
        const approved=trust.inspect(pinned,first.nowMs);
        if(!approved)return unavailable();
        const projection=await readAdminAuditMappedProjection(q,approved.window);
        if(projection.status!=='available')return unavailable();
        const verifier=createAdminAuditEvidenceVerifier({deployment:trust.deployment,maxAttestationAgeMs:trust.maxAttestationAgeMs,
          load:async()=>approved.attestation,resolveKey:async(_q,id)=>id===trust.keyId?trust.evidenceKey:null});
        if(await verifier(q,approved.window,projection.rows)!=='complete')return unavailable();
        const last=await inspectAuditPublisher(q,login,database,false);
        if(!last||last.pid!==first.pid||last.nowMs<first.nowMs||!trust.inspect(pinned,last.nowMs))return unavailable();
        // SQL independently checks login binding, generation, disabled state,
        // pinned current enabled key, DB clock and exact supplied expiry.
        const row=await q.one<{generation:string}>(
          'select generation from public.admin_audit_publish_disabled($1,$2::uuid,$3::bigint,$4,$5,$6::jsonb,$7::jsonb,$8::bigint)',
          [trust.deployment,trust.ownerId,approved.expectedGeneration,trust.keyId,trust.fingerprint,
            JSON.stringify(approved.window),JSON.stringify(approved.attestation),approved.expiresAtMs]);
        if(!row)return {status:'conflict'};
        if(row.generation!==approved.nextGeneration)throw Error('publication result rejected');
        return {status:'published_disabled',generation:row.generation};
      });
    }catch{return unavailable();}
  };
}
