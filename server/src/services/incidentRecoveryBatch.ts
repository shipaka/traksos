import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import type {AttentionSnapshot,AttentionRecord} from '../domain/ownerAttention.ts';
import {notifyIncidentRecoveryEscalation} from './incidentRecoveryEscalation.ts';
import {type IncidentRecoveryTriageIdentity,type IncidentRecoveryTriageRef} from './incidentRecoveryTriage.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799999;
const duration=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=60000&&Number(n)<=7*86400000;
export type IncidentQueuePriorityPolicy={reviewWithinMs:number;criticalAfterMs:number};
type NoticePolicy=NonNullable<Parameters<typeof notifyIncidentRecoveryEscalation>[1]>;
type BatchPolicy={enabled:boolean;notice:NoticePolicy;
  authorizeDiscoveryLocked:(q:Queryable,i:IncidentRecoveryTriageIdentity)=>Promise<boolean>};
type Cursor={consumedAtMs:number;correlationId:string};
type Candidate={correlation_id:string;attempt_id:string;consumed_at:Date};
type Row={id:string;appeared_at:Date;updated_at:Date;due_ms:string|null;priority:AttentionRecord['priority']};
type Counts={notified:number;alreadyNotified:number;notDue:number;stale:number;unavailable:number;uncertain:number};
type BatchResult={status:'unavailable'}|{status:'partial'|'complete_page';observed:number;counts:Counts;next:Cursor|null;scanExhausted:boolean};
const zero=():Counts=>({notified:0,alreadyNotified:0,notDue:0,stale:0,unavailable:0,uncertain:0});
const validQueue=(p:IncidentQueuePriorityPolicy)=>duration(p.reviewWithinMs)&&duration(p.criticalAfterMs);

/** Single canonical source in the existing authorized repeatable-read
 * transaction. Order before LIMIT. No duplicate record or notice side effect.
 * The latest assignment deadline is used only if bound to exact consumption.
 * Malformed metadata does not hide an unresolved incident.
 */
export async function readPrioritizedIncidentAttention(q:Queryable,asOf:number,p:IncidentQueuePriorityPolicy):Promise<AttentionSnapshot>{
  const source='manual_intervention' as const;
  if(!validQueue(p)||!time(asOf))return {source,coverage:'unavailable',records:[]};
  const rows=await q.query<Row>(`with base as (
    select o.correlation_id::text as id,o.started_at as appeared_at,o.updated_at,
      case when o.operation_kind='other' and o.component='worker'
        and o.source_key='diagnostics_cleanup' and o.outcome='failed'
        and o.disposition='schedule_retry' and o.retries_completed=0
        and o.retry_ref_consumed_at is not null and o.retry_ref_attempt_id is not null
        and o.retry_ref_consumed_at <= $1::timestamptz
        then floor(extract(epoch from o.retry_ref_consumed_at)*1000)::bigint end as consumed_ms,
      o.retry_ref_attempt_id::text as attempt_id,a.data as assignment
    from incident_operations o
    left join lateral (select data from audit_log
      where action='owner.incident.recovery_assignment.v1' and target=o.correlation_id::text
      order by id desc limit 1) a on true
    where o.disposition in ('manual_review','reconcile','schedule_retry')
      and o.outcome in ('failed','unknown') and o.updated_at <= $1::timestamptz
  ), deadlines as (
    select *,case when consumed_ms is null then null
      when assignment is null then consumed_ms+$2::bigint
      when assignment->>'attemptEventId'=attempt_id
        and assignment->>'consumedAtMs'=consumed_ms::text
        and assignment->>'dueAtMs' ~ '^[0-9]{1,15}$'
        then case when (assignment->>'dueAtMs')::bigint>consumed_ms
          and (assignment->>'dueAtMs')::bigint<=253402300799999
          then (assignment->>'dueAtMs')::bigint end
      end as due from base
  ), ranked as (
    select *,case when due is null then 2 when $3::bigint-due >= $4::bigint then 0
      when $3::bigint>due then 1 else 2 end as rank from deadlines
  ) select id,appeared_at,updated_at,due::text as due_ms,
    case rank when 0 then 'critical' when 1 then 'high' else 'normal' end as priority
    from ranked order by rank,due nulls last,updated_at,id limit 201`,
    [new Date(asOf),p.reviewWithinMs,asOf,p.criticalAfterMs]);
  const records:AttentionRecord[]=[];
  for(const row of rows.slice(0,200)){
    const appearedAt=new Date(row.appeared_at).getTime(),updatedAt=new Date(row.updated_at).getTime();
    const dueAt=row.due_ms===null?null:Number(row.due_ms);
    if(!uuid.test(row.id)||!time(appearedAt)||!time(updatedAt)||appearedAt>updatedAt||updatedAt>asOf)continue;
    const validDue=dueAt!==null&&time(dueAt)&&dueAt>=appearedAt;
    const priority=validDue&&asOf-dueAt>=p.criticalAfterMs?'critical':validDue&&asOf>dueAt?'high':'normal';
    records.push({id:row.id,state:'open',priority,appearedAt,updatedAt,dueAt:validDue?dueAt:null});
  }
  return {source,coverage:'partial',records};
}

/** Bounded manually authorized scan, not a scheduler. Cursor advances past
 * each observed row even if it is not due, already notified or unavailable.
 * Each notice is independently revalidated in its own existing K transaction.
 */
export async function processIncidentRecoveryBatch(db:Db,p:BatchPolicy|undefined,i:IncidentRecoveryTriageIdentity,
  limit:number,cursor:Cursor|null=null):Promise<BatchResult>{
  if(config.sandboxInstance||db.driver!=='pg'||p?.enabled!==true||p.notice?.enabled!==true||
    typeof p.authorizeDiscoveryLocked!=='function'||typeof p.notice.authorizeNoticeLocked!=='function'||
    !duration(p.notice.criticalAfterMs)||!Number.isInteger(limit)||limit<1||limit>25||
    (cursor!==null&&(!time(cursor.consumedAtMs)||!uuid.test(cursor.correlationId)))||
    p.notice.triage?.enabled!==true||i.actorId!==p.notice.triage.permanentOwnerId||
    !uuid.test(i.actorId)||!(/^[a-f0-9]{64}$/).test(i.sessionHash)||!duration(p.notice.triage.reviewWithinMs)||
    typeof p.notice.triage.authorizeLocked!=='function')return {status:'unavailable'};
  const identity={actorId:i.actorId,sessionHash:i.sessionHash};
  let rows:Candidate[]|null;
  try{rows=await db.tx(async q=>{
    await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
    if((await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary'))?.primary!==true)return null;
    const live=await q.one<{id:string}>(`select u.id::text from users u join sessions s on s.user_id=u.id
      where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
        and u.deleted_at is null and u.delete_requested_at is null and u.owner_id is null
        and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s`,
      [identity.actorId,identity.sessionHash]);
    if(live?.id!==identity.actorId||await p.authorizeDiscoveryLocked(q,{...identity})!==true)return null;
    return q.query<Candidate>(`select correlation_id::text,retry_ref_attempt_id::text as attempt_id,
      retry_ref_consumed_at as consumed_at from incident_operations
      where component='worker' and operation_kind='other' and source_key='diagnostics_cleanup'
        and outcome='failed' and disposition='schedule_retry' and retries_completed=0
        and retry_ref_consumed_at is not null and retry_ref_attempt_id is not null
        and retry_ref_consumed_at <= clock_timestamp()
        and ($1::timestamptz is null or
          (date_trunc('milliseconds',retry_ref_consumed_at),correlation_id)>
          ($1::timestamptz,$2::uuid))
      order by date_trunc('milliseconds',retry_ref_consumed_at),correlation_id limit $3`,
      [cursor===null?null:new Date(cursor.consumedAtMs),cursor?.correlationId??null,limit+1]);
  });}catch{return {status:'unavailable'};}
  if(rows===null)return {status:'unavailable'};
  // Validate the entire discovery result, including lookahead, before any
  // independently committing notice call. Never advance on an invalid key.
  if(!Array.isArray(rows)||rows.length>limit+1)return {status:'unavailable'};
  const refs:IncidentRecoveryTriageRef[]=[];
  let previous=cursor;
  for(const row of rows){
    const consumedAtMs=row?.consumed_at instanceof Date?row.consumed_at.getTime():NaN;
    if(!time(consumedAtMs)||typeof row?.correlation_id!=='string'||!uuid.test(row.correlation_id)||
      (previous!==null&&(consumedAtMs<previous.consumedAtMs||
        (consumedAtMs===previous.consumedAtMs&&row.correlation_id<=previous.correlationId))))
      return {status:'unavailable'};
    refs.push({correlationId:row.correlation_id,attemptEventId:row.attempt_id,consumedAtMs});
    previous={correlationId:row.correlation_id,consumedAtMs};
  }
  const counts=zero(),page=refs.slice(0,limit);
  let next:Cursor|null=null;
  for(const ref of page){
    next={correlationId:ref.correlationId,consumedAtMs:ref.consumedAtMs};
    if(typeof ref.attemptEventId!=='string'||!uuid.test(ref.attemptEventId)||ref.attemptEventId===ref.correlationId){counts.unavailable++;continue;}
    let v:Awaited<ReturnType<typeof notifyIncidentRecoveryEscalation>>;
    try{v=await notifyIncidentRecoveryEscalation(db,p.notice,identity,ref);}
    catch{counts.uncertain++;continue;}
    switch(v.status){
      case 'notified':counts.notified++;break;
      case 'already_notified':counts.alreadyNotified++;break;
      case 'not_due':counts.notDue++;break;
      case 'stale':counts.stale++;break;
      case 'unavailable':counts.unavailable++;break;
      case 'uncertain':counts.uncertain++;break;
    }
  }
  const scanExhausted=refs.length<=limit;
  return {status:!scanExhausted||counts.unavailable>0||counts.uncertain>0||counts.stale>0?'partial':'complete_page',
    observed:page.length,counts,next:scanExhausted?null:next,scanExhausted};
}
