import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799999;
export type IncidentRetryReceiptRef={correlationId:string;failureEventId:string;scheduleEventId:string;attemptEventId:string;resultEventId:string};
type Policy={
  enabled:boolean;statementTimeoutMs:number;
  // Must establish current read authority for this exact reference under the
  // same transaction; lock authority records against concurrent revocation.
  // Local reads only, no external I/O or separate transaction.
  authorizeLocked:(q:Queryable,ref:IncidentRetryReceiptRef)=>Promise<boolean>;
};
type Operation={correlation_id:string;component:string;operation_kind:string;source_key:string|null;
  started_at:Date;updated_at:Date;retry_not_before:Date|null;outcome:string;disposition:string;retries_completed:number;
  retry_ref_failure_id:string|null;retry_ref_schedule_id:string|null;retry_ref_attempt_id:string|null;
  retry_ref_result_id:string|null;retry_ref_reserved_at:Date|null;retry_ref_consumed_at:Date|null};
type Event={event_id:string;correlation_id:string;occurred_at:Date;event_kind:string;reason_code:string};
type Receipt={status:'unavailable'|'unconfirmed'}|{
  status:'committed';correlationId:string;attemptEventId:string;resultEventId:string;completedAtMs:number;
};
const unavailable=():Receipt=>({status:'unavailable'});
const unconfirmed=():Receipt=>({status:'unconfirmed'});

/** Positive-only receipt of the exact local transaction F. Never infer
 * rollback, permit execution, or manufacture a result when evidence is absent.
 * Must use the primary database and the same lock protocol as F.
 */
export async function readIncidentRetryReceipt(db:Db,policy:Policy|undefined,p:IncidentRetryReceiptRef):Promise<Receipt>{
  if(config.sandboxInstance||db.driver!=='pg'||policy?.enabled!==true||
    typeof policy.authorizeLocked!=='function'||!Number.isInteger(policy.statementTimeoutMs)||
    policy.statementTimeoutMs<100||policy.statementTimeoutMs>30000)return unavailable();
  const ids=[p.correlationId,p.failureEventId,p.scheduleEventId,p.attemptEventId,p.resultEventId];
  if(!ids.every(v=>typeof v==='string'&&uuid.test(v))||new Set(ids).size!==ids.length)return unavailable();
  const ref={correlationId:p.correlationId,failureEventId:p.failureEventId,scheduleEventId:p.scheduleEventId,
    attemptEventId:p.attemptEventId,resultEventId:p.resultEventId};
  try{
    return await db.tx<Receipt>(async q=>{
      await q.query("select set_config('statement_timeout',$1,true),set_config('lock_timeout',$1,true)",
        [String(policy.statementTimeoutMs)+'ms']);
      const primary=await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary');
      if(primary?.primary!==true)return unavailable();
      const lock=await q.one<{acquired:boolean}>(
        'select pg_try_advisory_xact_lock($1::int,$2::int) as acquired',[1414679379,13]);
      if(lock?.acquired!==true)return unavailable();
      const row=await q.one<Operation>(`select correlation_id::text,component,operation_kind,
        to_jsonb(o)->>'source_key' as source_key,started_at,updated_at,retry_not_before,
        outcome,disposition,retries_completed,retry_ref_failure_id::text,retry_ref_schedule_id::text,
        retry_ref_attempt_id::text,retry_ref_result_id::text,retry_ref_reserved_at,retry_ref_consumed_at
        from incident_operations o
        where correlation_id=$1 for share of o`,[ref.correlationId]);
      // Do not distinguish a missing row from a denied or unrelated reference.
      if(await policy.authorizeLocked(q,{...ref})!==true)return unavailable();
      if(!row||row.correlation_id!==ref.correlationId||row.component!=='worker'||
        row.operation_kind!=='other'||row.source_key!=='diagnostics_cleanup')return unconfirmed();
      if(row.outcome!=='succeeded'||row.disposition!=='none'||row.retries_completed!==1||
        row.retry_not_before!==null)return unconfirmed();
      if(row.retry_ref_failure_id!==ref.failureEventId||row.retry_ref_schedule_id!==ref.scheduleEventId||
        row.retry_ref_attempt_id!==ref.attemptEventId||row.retry_ref_result_id!==ref.resultEventId)return unconfirmed();
      const reserved=row.retry_ref_reserved_at?.getTime(),consumed=row.retry_ref_consumed_at?.getTime();
      if(!time(reserved)||!time(consumed)||consumed<reserved)return unconfirmed();
      const started=row.started_at?.getTime(),completed=row.updated_at?.getTime();
      if(!time(started)||!time(completed)||completed<started)return unconfirmed();
      // Bounded positive proof, with exact IDs rather than guessing event order
      // from UUIDs when two events have the same timestamp.
      const events=await q.query<Event>(`select event_id::text,correlation_id::text,occurred_at,event_kind,reason_code
        from incident_operation_events where correlation_id=$1
        and event_kind in ('confirmed_failure','retry_scheduled','retry_attempted','confirmed_success')
        order by occurred_at,event_id limit 5`,[ref.correlationId]);
      if(events.length!==4||new Set(events.map(e=>e.event_id)).size!==4||
        events.some(e=>e.correlation_id!==ref.correlationId))return unconfirmed();
      const exact=(id:string,kind:string,reason:string)=>{
        const e=events.find(e=>e.event_id===id);
        return e?.event_kind===kind&&e.reason_code===reason?e.occurred_at?.getTime():undefined;
      };
      const failure=exact(ref.failureEventId,'confirmed_failure','confirmed_failure');
      const schedule=exact(ref.scheduleEventId,'retry_scheduled','verified_safe_transient_failure');
      const attempt=exact(ref.attemptEventId,'retry_attempted','verified_safe_transient_failure');
      const result=exact(ref.resultEventId,'confirmed_success','confirmed_success');
      if(!time(failure)||!time(schedule)||!time(attempt)||!time(result)||started>failure||
        failure>=schedule||schedule>=reserved||consumed>attempt||attempt>result||result!==completed)return unconfirmed();
      // Reject any additional event since the selected failure, except the
      // exact four events in this receipt. Absence of such events is only
      // evidence under the canonical append-only writer/locking contract.
      const extra=await q.one<{event_id:string}>(`select event_id::text from incident_operation_events
        where correlation_id=$1 and occurred_at >= $2
        and event_id not in ($3::uuid,$4::uuid,$5::uuid,$6::uuid) limit 1`,
        [ref.correlationId,new Date(failure),ref.failureEventId,ref.scheduleEventId,ref.attemptEventId,ref.resultEventId]);
      if(extra)return unconfirmed();
      return {status:'committed',correlationId:ref.correlationId,attemptEventId:ref.attemptEventId,
        resultEventId:ref.resultEventId,completedAtMs:completed};
    });
  }catch{return unavailable();}
}
