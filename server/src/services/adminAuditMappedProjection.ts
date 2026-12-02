import type {Queryable} from '../db/index.ts';
import type {AuditObservation} from '../domain/adminAuditSignals.ts';
import type {AuditWindow} from './adminAuditSnapshot.ts';
import {adminAuditEvidenceCommitment} from './adminAuditEvidence.ts';

export const ADMIN_AUDIT_MAX_ROWS=20_000;
const actions=['user.roles','balance.adjust','client.fee','client.bonus','order.discount','payment.refund','payment.invoice_refund_confirmed'];
const settings=['pricing','fees','payments','referral','cancel','amount','dispatch'];
interface AuditRow {id:string;actor_id:string|null;action:string;section:string;at_ms:string}
export type AuditMappedProjection=
  | {status:'available';rows:AuditObservation[]}
  | {status:'overflow'}
  | {status:'unavailable'};

/** Existing audit_log projection shared by runtime verifier and offline issuer.
 * Caller must establish authorized primary read-only snapshot and closed window.
 * This reader alone never proves independent coverage or provenance.
 */
export async function readAdminAuditMappedProjection(q:Queryable,w:AuditWindow):Promise<AuditMappedProjection>{
  try{
    if(!adminAuditEvidenceCommitment(w,[]))return {status:'unavailable'};
    const raw=await q.query<AuditRow>(
      `select id::text as id,actor_id::text as actor_id,action,
          case when action='settings.update' then target else 'redacted' end as section,
          floor(extract(epoch from created_at)*1000)::bigint::text as at_ms
          from audit_log where created_at >= to_timestamp($1::double precision/1000)
          and created_at < to_timestamp($2::double precision/1000)
          and (action=any($3::text[]) or (action='settings.update' and target=any($4::text[])))
          order by created_at,id limit $5`,[w.fromMs,w.toMs,[...actions],[...settings],ADMIN_AUDIT_MAX_ROWS+1]);
    if(!Array.isArray(raw))return {status:'unavailable'};
    if(raw.length>ADMIN_AUDIT_MAX_ROWS)return {status:'overflow'};
    const rows:AuditObservation[]=[];
    for(const row of raw){
      if(!row||typeof row.at_ms!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(row.at_ms)||
        !(actions.includes(row.action)&&row.section==='redacted'||row.action==='settings.update'&&settings.includes(row.section)))
        return {status:'unavailable'};
      rows.push({id:row.id,actorId:row.actor_id,action:row.action,target:row.section,occurredAtMs:Number(row.at_ms)});
    }
    if(!adminAuditEvidenceCommitment(w,rows))return {status:'unavailable'};
    return {status:'available',rows};
  }catch{return {status:'unavailable'};}
}
