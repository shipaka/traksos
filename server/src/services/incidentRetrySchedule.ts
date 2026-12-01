import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import {decideIncidentRecovery} from '../domain/incidentRecovery.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799999;
type Request={correlationId:string;failureEventId:string;scheduleEventId:string};
type EvidenceRef={correlationId:string;failureEventId:string;sourceKey:'diagnostics_cleanup';failureAtMs:number};
type Evidence=EvidenceRef&{
  // Both claims must be established by the canonical source under its lock.
  confirmedFailure:true;explicitApproval:true;verifiedIdempotent:true;
  failure:'transient';validUntilMs:number;
};
type Policy={
  enabled:boolean;initialDelayMs:number;maxDelayMs:number;
  // Transaction-local local data only; no external effects, no network, no
  // callback opening a different DB transaction. Db.tx may retry its closure.
  verifyLocked:(q:Queryable,ref:EvidenceRef)=>Promise<Evidence|null>;
};
type Operation={
  correlation_id:string;component:string;operation_kind:string;source_key:string|null;
  outcome:string;disposition:string;updated_at:Date;deadline_at:Date;
  retries_completed:number;retry_not_before:Date|null;
};
type Event={event_id:string;occurred_at:Date;event_kind:string;reason_code:string};
type Result={status:'blocked'|'unavailable'}|{status:'scheduled';notBeforeMs:number};
const blocked=():Result=>({status:'blocked'});
const unavailable=():Result=>({status:'unavailable'});

/** Internal candidate for the FIRST schedule only; never calls an executor.
 * The existing operation/event tables remain the sole lifecycle authority.
 */
export async function scheduleFirstIncidentRetry(db:Db,policy:Policy|undefined,p:Request):Promise<Result>{
  if(config.sandboxInstance||db.driver!=='pg'||policy?.enabled!==true||
    typeof policy.verifyLocked!=='function'||!time(policy.initialDelayMs)||policy.initialDelayMs<1||
    !time(policy.maxDelayMs)||policy.maxDelayMs<policy.initialDelayMs||policy.maxDelayMs>86400000)
    return unavailable();
  if(![p.correlationId,p.failureEventId,p.scheduleEventId].every(v=>typeof v==='string'&&uuid.test(v))||
    p.failureEventId===p.scheduleEventId)return blocked();
  try{
    return await db.tx<Result>(async q=>{
      const row=await q.one<Operation>(`select correlation_id::text,component,operation_kind,
        to_jsonb(o)->>'source_key' as source_key,outcome,disposition,updated_at,deadline_at,
        retries_completed,retry_not_before from incident_operations o
        where correlation_id=$1 for update of o`,[p.correlationId]);
      // Missing source_key on an older deployment is NULL and fails closed.
      if(!row||row.correlation_id!==p.correlationId||row.component!=='worker'||
        row.operation_kind!=='other'||row.source_key!=='diagnostics_cleanup'||
        row.outcome!=='failed'||row.disposition!=='manual_review'||
        row.retries_completed!==0||row.retry_not_before!==null)return blocked();
      const failureAtMs=row.updated_at?.getTime(),deadlineMs=row.deadline_at?.getTime();
      if(!time(failureAtMs)||!time(deadlineMs))return blocked();
      // Require one unambiguous last event, the exact confirmed failure.
      // Same-time events are ambiguous, not ordered by a random UUID.
      const events=await q.query<Event>(`select event_id::text,occurred_at,event_kind,reason_code
        from incident_operation_events where correlation_id=$1
        order by occurred_at desc,event_id desc limit 2`,[p.correlationId]);
      const event=events[0];
      if(!event||event.event_id!==p.failureEventId||event.occurred_at?.getTime()!==failureAtMs||
        event.event_kind!=='confirmed_failure'||event.reason_code!=='confirmed_failure'||
        (events[1]&&events[1].occurred_at?.getTime()===failureAtMs))return blocked();
      const previous=await q.one<{event_id:string}>(`select event_id::text from incident_operation_events
        where correlation_id=$1 and event_kind in ('retry_scheduled','retry_attempted') limit 1`,[p.correlationId]);
      if(previous)return blocked();
      const ref:EvidenceRef={correlationId:p.correlationId,failureEventId:p.failureEventId,
        sourceKey:'diagnostics_cleanup',failureAtMs};
      const e=await policy.verifyLocked(q,{...ref});
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      const nowMs=clock?.at?.getTime();
      if(!time(nowMs)||nowMs<=failureAtMs||!e||e.correlationId!==ref.correlationId||
        e.failureEventId!==ref.failureEventId||e.sourceKey!==ref.sourceKey||e.failureAtMs!==ref.failureAtMs||
        e.confirmedFailure!==true||e.explicitApproval!==true||e.verifiedIdempotent!==true||
        e.failure!=='transient'||!time(e.validUntilMs)||e.validUntilMs<=nowMs)return blocked();
      const decision=decideIncidentRecovery({operation:'other',outcome:'failed',failure:e.failure,
        replaySafety:'verified_idempotent',nowMs,deadlineMs,retriesCompleted:0,maxRetries:1,
        initialDelayMs:policy.initialDelayMs,maxDelayMs:policy.maxDelayMs});
      if(decision.action!=='schedule_retry'||!time(decision.notBeforeMs)||
        decision.notBeforeMs>=e.validUntilMs)return blocked();
      const at=new Date(nowMs),notBefore=new Date(decision.notBeforeMs);
      // The event UUID is a stable admission request identity, not an external
      // provider idempotency key. Conflicting reuse rolls back, never grants replay.
      const inserted=await q.one<{event_id:string}>(`insert into incident_operation_events
        (event_id,correlation_id,occurred_at,event_kind,reason_code)
        values ($1,$2,$3,'retry_scheduled','verified_safe_transient_failure')
        on conflict(event_id) do nothing returning event_id::text`,[p.scheduleEventId,p.correlationId,at]);
      if(inserted?.event_id!==p.scheduleEventId)throw new Error('incident_schedule_event_conflict');
      const changed=await q.one<{correlation_id:string}>(`update incident_operations
        set disposition='schedule_retry',updated_at=$2,retry_not_before=$3
        where correlation_id=$1 and outcome='failed' and disposition='manual_review'
          and retries_completed=0 and retry_not_before is null returning correlation_id::text`,
        [p.correlationId,at,notBefore]);
      if(changed?.correlation_id!==p.correlationId)throw new Error('incident_schedule_conflict');
      return {status:'scheduled',notBeforeMs:decision.notBeforeMs};
    });
  }catch{
    // A lost commit acknowledgement is ambiguous; callers must reread the
    // canonical incident, not infer failure and resubmit or execute.
    return unavailable();
  }
}
