import {randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import type {IncidentRetryReceiptRef} from './incidentRetryReceipt.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799999;
type ScheduleRef=Pick<IncidentRetryReceiptRef,'correlationId'|'failureEventId'|'scheduleEventId'>;
type Policy={enabled:boolean;statementTimeoutMs:number;
  // Must independently establish exact live authority and hold its locks.
  // No external I/O or effects; Db.tx may retry its closure.
  authorizeLocked:(q:Queryable,mode:'reserve'|'read',ref:ScheduleRef)=>Promise<boolean>};
type Row={correlation_id:string;component:string;operation_kind:string;source_key:string|null;
  outcome:string;disposition:string;updated_at:Date;retry_not_before:Date|null;retries_completed:number;
  retry_ref_failure_id:string|null;retry_ref_schedule_id:string|null;retry_ref_attempt_id:string|null;
  retry_ref_result_id:string|null;retry_ref_reserved_at:Date|null};
type Event={event_id:string;event_kind:string;reason_code:string;occurred_at:Date};
type Result={status:'unavailable'|'blocked'|'already_reserved'|'uncertain'|'unconfirmed'}|
  {status:'reserved'|'recorded';ref:IncidentRetryReceiptRef;reservedAtMs:number};
const available=(db:Db,p:Policy|undefined):p is Policy=>!config.sandboxInstance&&db.driver==='pg'&&
  p?.enabled===true&&typeof p.authorizeLocked==='function'&&Number.isInteger(p.statementTimeoutMs)&&
  p.statementTimeoutMs>=100&&p.statementTimeoutMs<=30000;
const valid=(p:ScheduleRef)=>[p.correlationId,p.failureEventId,p.scheduleEventId].every(v=>typeof v==='string'&&uuid.test(v))&&
  new Set([p.correlationId,p.failureEventId,p.scheduleEventId]).size===3;
async function lock(q:Queryable,p:Policy){
  await q.query("select set_config('statement_timeout',$1,true),set_config('lock_timeout',$1,true)",
    [String(p.statementTimeoutMs)+'ms']);
  const primary=await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary');
  if(primary?.primary!==true)return false;
  return (await q.one<{acquired:boolean}>('select pg_try_advisory_xact_lock($1::int,$2::int) as acquired',
    [1414679379,13]))?.acquired===true;
}
async function row(q:Queryable,id:string,write:boolean){
  return q.one<Row>(`select correlation_id::text,component,operation_kind,source_key,outcome,disposition,
    updated_at,retry_not_before,retries_completed,retry_ref_failure_id::text,retry_ref_schedule_id::text,
    retry_ref_attempt_id::text,retry_ref_result_id::text,retry_ref_reserved_at
    from incident_operations where correlation_id=$1 for ${write?'update':'share'}`,[id]);
}
const eligible=(r:Row|null,id:string):r is Row=>!!r&&r.correlation_id===id&&r.component==='worker'&&
  r.operation_kind==='other'&&r.source_key==='diagnostics_cleanup';
const empty=(r:Row)=>[r.retry_ref_failure_id,r.retry_ref_schedule_id,r.retry_ref_attempt_id,
  r.retry_ref_result_id,r.retry_ref_reserved_at].every(x=>x===null);
function decode(r:Row,p:ScheduleRef):Result{
  if(r.retry_ref_failure_id!==p.failureEventId||r.retry_ref_schedule_id!==p.scheduleEventId||
    typeof r.retry_ref_attempt_id!=='string'||typeof r.retry_ref_result_id!=='string'||
    !uuid.test(r.retry_ref_attempt_id)||!uuid.test(r.retry_ref_result_id)||
    new Set([p.correlationId,p.failureEventId,p.scheduleEventId,r.retry_ref_attempt_id,r.retry_ref_result_id]).size!==5)
    return {status:'unconfirmed'};
  const reservedAtMs=r.retry_ref_reserved_at?.getTime();
  if(!time(reservedAtMs))return {status:'unconfirmed'};
  return {status:'recorded',ref:{...p,attemptEventId:r.retry_ref_attempt_id,resultEventId:r.retry_ref_result_id},reservedAtMs};
}

/** One durable reservation, before any execution transaction. A reservation
 * is not execution permission. Only a separate, integrated one-shot
 * admission may call F; recorded/uncertain results are readback only.
 */
export async function reserveIncidentRetryReference(db:Db,policy:Policy|undefined,p:ScheduleRef):Promise<Result>{
  if(!available(db,policy)||!valid(p))return {status:'unavailable'};
  const ref={correlationId:p.correlationId,failureEventId:p.failureEventId,scheduleEventId:p.scheduleEventId};
  try{
    return await db.tx<Result>(async q=>{
      if(!await lock(q,policy))return {status:'unavailable'};
      const r=await row(q,ref.correlationId,true);
      if(await policy.authorizeLocked(q,'reserve',{...ref})!==true)return {status:'unavailable'};
      if(!eligible(r,ref.correlationId))return {status:'blocked'};
      if(!empty(r))return decode(r,ref).status==='recorded'?{status:'already_reserved'}:{status:'blocked'};
      if(r.outcome!=='failed'||r.disposition!=='schedule_retry'||r.retries_completed!==0)return {status:'blocked'};
      const scheduledAt=r.updated_at?.getTime(),due=r.retry_not_before?.getTime();
      if(!time(scheduledAt)||!time(due)||due<=scheduledAt)return {status:'blocked'};
      const events=await q.query<Event>(`select event_id::text,event_kind,reason_code,occurred_at
        from incident_operation_events where correlation_id=$1
        order by occurred_at desc,event_id desc limit 3`,[ref.correlationId]);
      const [s,f,older]=events;
      const failureAt=f?.occurred_at?.getTime();
      if(!s||s.event_id!==ref.scheduleEventId||s.event_kind!=='retry_scheduled'||
        s.reason_code!=='verified_safe_transient_failure'||s.occurred_at?.getTime()!==scheduledAt||
        !f||f.event_id!==ref.failureEventId||f.event_kind!=='confirmed_failure'||
        f.reason_code!=='confirmed_failure'||!time(failureAt)||failureAt>=scheduledAt||
        (older&&older.occurred_at?.getTime()===failureAt))return {status:'blocked'};
      const prior=await q.one<{event_id:string}>(`select event_id::text from incident_operation_events
        where correlation_id=$1 and (event_kind='retry_attempted'
          or (event_kind='retry_scheduled' and event_id<>$2)) limit 1`,[ref.correlationId,ref.scheduleEventId]);
      if(prior)return {status:'blocked'};
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      const now=clock?.at?.getTime();
      if(!time(now)||now<due)return {status:'blocked'};
      const attemptEventId=randomUUID(),resultEventId=randomUUID();
      if(new Set([ref.correlationId,ref.failureEventId,ref.scheduleEventId,attemptEventId,resultEventId]).size!==5)
        throw Error('retry_reference_collision');
      const changed=await q.one<Row>(`update incident_operations set retry_ref_failure_id=$2,
        retry_ref_schedule_id=$3,retry_ref_attempt_id=$4,retry_ref_result_id=$5,retry_ref_reserved_at=$6
        where correlation_id=$1 and retry_ref_reserved_at is null and outcome='failed'
          and disposition='schedule_retry' and retries_completed=0
        returning correlation_id::text, retry_ref_failure_id::text,retry_ref_schedule_id::text,
          retry_ref_attempt_id::text,retry_ref_result_id::text,retry_ref_reserved_at`,
        [ref.correlationId,ref.failureEventId,ref.scheduleEventId,attemptEventId,resultEventId,new Date(now)]);
      const recorded=changed?.correlation_id===ref.correlationId?decode(changed,ref):null;
      if(recorded?.status!=='recorded'||recorded.ref.attemptEventId!==attemptEventId||
        recorded.ref.resultEventId!==resultEventId||recorded.reservedAtMs!==now)
        throw Error('retry_reference_conflict');
      return {status:'reserved',ref:recorded.ref,reservedAtMs:now};
    });
  }catch{return {status:'uncertain'};}
}

/** Restart discovery uses original schedule IDs, not client-supplied attempt
 * IDs. This read does not call the executor or create another reservation.
 */
export async function readIncidentRetryReference(db:Db,policy:Policy|undefined,p:ScheduleRef):Promise<Result>{
  if(!available(db,policy)||!valid(p))return {status:'unavailable'};
  const ref={correlationId:p.correlationId,failureEventId:p.failureEventId,scheduleEventId:p.scheduleEventId};
  try{
    return await db.tx<Result>(async q=>{
      if(!await lock(q,policy))return {status:'unavailable'};
      const r=await row(q,ref.correlationId,false);
      if(await policy.authorizeLocked(q,'read',{...ref})!==true)return {status:'unavailable'};
      if(!eligible(r,ref.correlationId))return {status:'unconfirmed'};
      return decode(r,ref);
    });
  }catch{return {status:'unavailable'};}
}
