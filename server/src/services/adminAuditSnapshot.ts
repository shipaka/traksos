import type {Db,Queryable} from '../db/index.ts';
import {summarizeAdminAuditSignals as summarize,type AuditSignalReport,type AuditSignalPolicy,type AuditObservation} from '../domain/adminAuditSignals.ts';

export interface AuditOwnerSession {ownerId:string;sessionHash:string}
export interface AuditWindow {fromMs:number;toMs:number;policy:AuditSignalPolicy}
export interface AdminAuditAuthority {
  // Trusted server composition only. No caller-supplied policy, window or authority.
  authorize(q:Queryable,caller:AuditOwnerSession,window?:AuditWindow):Promise<boolean>;
  selectClosedWindow(q:Queryable,caller:AuditOwnerSession):Promise<AuditWindow|null>;
  // Verify exact rows, historical actor attribution, retention, writer provenance and
  // completeness of the mapped subset in the same DB snapshot. No default allow.
  verifyEvidence(q:Queryable,window:AuditWindow,rows:readonly AuditObservation[]):Promise<'complete'|'partial'|'unavailable'>;
}
const MAX_ROWS=20_000,MAX_WINDOW=31*24*60*60*1000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const hidden=(status:AuditSignalReport['status']='unavailable'):AuditSignalReport=>({status,signals:[],unclassifiedEvents:null,unattributedSensitiveEvents:null});
const actions=['user.roles','balance.adjust','client.fee','client.bonus','order.discount','payment.refund','payment.invoice_refund_confirmed'];
const settings=['pricing','fees','payments','referral','cancel','amount','dispatch'];
interface AuditRow {id:string;actor_id:string|null;action:string;section:string;at_ms:string}
export async function readAdminAuditSnapshot(db:Db,caller:AuditOwnerSession,authority:AdminAuditAuthority):Promise<AuditSignalReport>{
  if(db.driver!=='pg'||!caller||!uuid(caller.ownerId)||typeof caller.sessionHash!=='string'||!/^[0-9a-f]{64}$/.test(caller.sessionHash))return hidden();
  const identity={ownerId:caller.ownerId,sessionHash:caller.sessionHash};
  try{
    const result=await db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      if(await authority.authorize(q,{...identity})!==true)return null;
      const selected=await authority.selectClosedWindow(q,{...identity});
      if(!selected)return null;
      const w=structuredClone(selected);
      if(!time(w.fromMs)||!time(w.toMs)||w.toMs<=w.fromMs||w.toMs-w.fromMs>MAX_WINDOW)return null;
      const preliminary=summarize({...w,coverage:'complete',observations:[]});
      if(preliminary.status!=='complete')return null;
      const clock=await q.one<{now_ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as now_ms');
      const now=Number(clock?.now_ms);
      if(!time(now)||w.toMs>now)return null;
      if(await authority.authorize(q,{...identity},structuredClone(w))!==true)return null;
      // Exact action subset, no arbitrary target or audit_log.data read into the application.
      const raw=await q.query<AuditRow>(
        `select id::text as id,actor_id::text as actor_id,action,
          case when action='settings.update' then target else 'redacted' end as section,
          floor(extract(epoch from created_at)*1000)::bigint::text as at_ms
          from audit_log where created_at >= to_timestamp($1::double precision/1000)
          and created_at < to_timestamp($2::double precision/1000)
          and (action=any($3::text[]) or (action='settings.update' and target=any($4::text[])))
          order by created_at,id limit $5`,[w.fromMs,w.toMs,actions,settings,MAX_ROWS+1]);
      if(raw.length>MAX_ROWS)return {window:w,report:hidden('partial')};
      const rows:AuditObservation[]=[];
      for(const row of raw){
        if(!row||typeof row.at_ms!=='string'||!/^\d{1,16}$/.test(row.at_ms)||
          !(actions.includes(row.action)&&row.section==='redacted'||row.action==='settings.update'&&settings.includes(row.section)))return null;
        rows.push({id:row.id,actorId:row.actor_id,action:row.action,target:row.section,occurredAtMs:Number(row.at_ms)});
      }
      const coverage=await authority.verifyEvidence(q,structuredClone(w),structuredClone(rows));
      if(!['complete','partial','unavailable'].includes(coverage))return null;
      const report=summarize({...w,coverage,observations:rows});
      // This reader covers mapped actions only; it cannot count all other audit events.
      report.unclassifiedEvents=null;
      return {window:w,report};
    });
    if(!result)return hidden();
    // Fresh read outside repeatable-read snapshot. Still not atomic with later HTTP delivery.
    if(await authority.authorize(db,{...identity},structuredClone(result.window))!==true)return hidden();
    return result.report;
  }catch{return hidden();}
}
