import type {Db} from '../db/index.ts';
import {config} from '../config.ts';
type Policy={enabled:boolean;database:string;operatorLogin:string;operatorOid:string;deploymentId:string;ownerId:string};
type Report={status:'unavailable'}|{status:'empty'}|{status:'observed';requestId:string;phase:'reserved'|'dispatched'|'confirmed'|'not_dispatched';evidencePresent:boolean;noticeCount:number;next:'manual_review_only'};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const name=/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;
/** Read-only operator observation. No automatic settlement, release, repeat
 * dispatch, or conclusion that absence of a notice proves no side effects. */
export async function inspectIncidentBatchLane(db:Db,p:Policy|undefined):Promise<Report>{
 if(config.sandboxInstance||db.driver!=='pg'||p?.enabled!==true||!name.test(p.database)||
   !name.test(p.operatorLogin)||!/^[1-9][0-9]{0,9}$/.test(p.operatorOid)||
   Number(p.operatorOid)>4294967295||!uuid.test(p.ownerId)||!uuid.test(p.deploymentId))return {status:'unavailable'};
 const policy={...p};
 try{return await db.tx<Report>(async q=>{
   await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
   const r=await q.one<{ok:boolean}>(`select current_database()=$1 and session_user::text=$2 and current_user::text=$2
     and exists(select 1 from pg_catalog.pg_roles where rolname=session_user and oid=$3::oid and not rolsuper)
     and not pg_is_in_recovery() and current_setting('transaction_isolation')='read committed' as ok`,
     [policy.database,policy.operatorLogin,policy.operatorOid]);
   if(r?.ok!==true)return {status:'unavailable'};
   const rows=await q.query<{request_id:string|null;phase:string;evidence_present:boolean;notice_count:number}>(
     'select request_id,phase,evidence_present,notice_count from incident_batch_control.inspect_batch_lane($1::uuid,$2::uuid)',
     [policy.deploymentId,policy.ownerId]);
   const a=rows[0];
   if(rows.length!==1||!a||typeof a.evidence_present!=='boolean'||!Number.isSafeInteger(a.notice_count)||a.notice_count<0||a.notice_count>25)return {status:'unavailable'};
   if(a.phase==='empty')return a.request_id===null&&!a.evidence_present&&a.notice_count===0?{status:'empty'}:{status:'unavailable'};
   if(!a.request_id||!uuid.test(a.request_id)||(a.phase!=='reserved'&&a.phase!=='dispatched'&&a.phase!=='confirmed'&&a.phase!=='not_dispatched')||
     (a.phase==='confirmed'&&!a.evidence_present)||((a.phase==='reserved'||a.phase==='not_dispatched')&&(a.evidence_present||a.notice_count!==0)))return {status:'unavailable'};
   return {status:'observed',requestId:a.request_id,phase:a.phase,evidencePresent:a.evidence_present,noticeCount:a.notice_count,next:'manual_review_only'};
 });}catch{return {status:'unavailable'};}
}
