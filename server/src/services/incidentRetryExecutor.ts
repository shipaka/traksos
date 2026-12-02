import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799999;
const retentionMs=30*24*60*60*1000;
// Same two-int lock as WorkerCycleGate.diagnosticsCleanup (#337).
const workerLock=[1414679379,13];
type Request={correlationId:string;failureEventId:string;scheduleEventId:string;attemptEventId:string;resultEventId:string};
type Ref={correlationId:string;failureEventId:string;scheduleEventId:string;
  failureAtMs:number;scheduledAtMs:number;notBeforeMs:number;startedAtMs:number};
type Evidence=Ref&{
  sourceKey:'diagnostics_cleanup';confirmedFailure:true;explicitApproval:true;
  verifiedIdempotent:true;originalCutoffVerified:true;sharedSourceLockEnforced:true;
  cutoffMs:number;validUntilMs:number;
};
type Policy={
  enabled:boolean;statementTimeoutMs:number;
  // Must lock independent approval and canonical original cutoff on this
  // transaction. No mutation, external I/O or separate transaction allowed.
  verifyLocked:(q:Queryable,ref:Ref)=>Promise<Evidence|null>;
  authorizeLaunchLocked:(q:Queryable,request:Request)=>Promise<boolean>;
};
type Operation={correlation_id:string;component:string;operation_kind:string;source_key:string|null;
  outcome:string;disposition:string;started_at:Date;updated_at:Date;retry_not_before:Date|null;retries_completed:number;
  retry_ref_failure_id:string|null;retry_ref_schedule_id:string|null;retry_ref_attempt_id:string|null;
  retry_ref_result_id:string|null;retry_ref_reserved_at:Date|null;retry_ref_consumed_at:Date|null};
type Event={event_id:string;occurred_at:Date;event_kind:string;reason_code:string};
type Result={status:'blocked'|'unavailable'|'uncertain'|'completed'};
const blocked=():Result=>({status:'blocked'});
type PhaseResult=Result|{status:'admitted';consumedAtMs:number};

/** A single local SQL recovery transaction, not a generic external executor.
 * All effects (including the receipt) roll back together. The original source
 * and every ordinary cleanup must cooperate with the same advisory lock.
 */
export async function executeFirstIncidentRetry(db:Db,policy:Policy|undefined,p:Request):Promise<Result>{
  if(config.sandboxInstance||db.driver!=='pg'||policy?.enabled!==true||
    typeof policy.verifyLocked!=='function'||typeof policy.authorizeLaunchLocked!=='function'||!Number.isInteger(policy.statementTimeoutMs)||
    policy.statementTimeoutMs<100||policy.statementTimeoutMs>30000)return {status:'unavailable'};
  const ids=[p.correlationId,p.failureEventId,p.scheduleEventId,p.attemptEventId,p.resultEventId];
  if(!ids.every(v=>typeof v==='string'&&uuid.test(v))||new Set(ids).size!==ids.length)return blocked();
  // Copy the exact reference before crossing any async boundary.
  const request:Request={correlationId:p.correlationId,failureEventId:p.failureEventId,
    scheduleEventId:p.scheduleEventId,attemptEventId:p.attemptEventId,resultEventId:p.resultEventId};
  try{
    const admission=await runPhase(db,policy,request,null);
    if(admission.status!=='admitted')return admission;
    // Only the fresh acknowledged admission can enter the private second phase.
    // A crash or ambiguous acknowledgement permanently consumes the reference.
    const result=await runPhase(db,policy,request,admission.consumedAtMs);
    return result.status==='completed'?result:{status:'uncertain'};
  }catch{return {status:'uncertain'};}
}

async function runPhase(db:Db,policy:Policy,p:Request,consumedAtMs:number|null):Promise<PhaseResult>{
    return db.tx<PhaseResult>(async q=>{
      await q.query("select set_config('statement_timeout',$1,true),set_config('lock_timeout',$1,true)",
        [String(policy.statementTimeoutMs)+'ms']);
      const primary=await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary');
      if(primary?.primary!==true)return {status:'unavailable'};
      // Do not call from inside WorkerCycleGate holding this session lock.
      const lock=await q.one<{acquired:boolean}>(
        'select pg_try_advisory_xact_lock($1::int,$2::int) as acquired',workerLock);
      if(lock?.acquired!==true)return blocked();
      const row=await q.one<Operation>(`select correlation_id::text,component,operation_kind,
        to_jsonb(o)->>'source_key' as source_key,outcome,disposition,started_at,updated_at,
        retry_not_before,retries_completed,retry_ref_failure_id::text,retry_ref_schedule_id::text,
        retry_ref_attempt_id::text,retry_ref_result_id::text,retry_ref_reserved_at,retry_ref_consumed_at
        from incident_operations o
        where correlation_id=$1 for update of o`,[p.correlationId]);
      if(!row||row.correlation_id!==p.correlationId||row.component!=='worker'||
        row.operation_kind!=='other'||row.source_key!=='diagnostics_cleanup'||
        row.outcome!=='failed'||row.disposition!=='schedule_retry'||row.retries_completed!==0)return blocked();
      if(row.retry_ref_failure_id!==p.failureEventId||row.retry_ref_schedule_id!==p.scheduleEventId||
        row.retry_ref_attempt_id!==p.attemptEventId||row.retry_ref_result_id!==p.resultEventId)return blocked();
      const reservedAt=row.retry_ref_reserved_at?.getTime();
      if(!time(reservedAt)||(consumedAtMs===null?row.retry_ref_consumed_at!==null:
        row.retry_ref_consumed_at?.getTime()!==consumedAtMs))return blocked();
      const startedAtMs=row.started_at?.getTime(),scheduledAtMs=row.updated_at?.getTime(),
        notBeforeMs=row.retry_not_before?.getTime();
      if(!time(startedAtMs)||!time(scheduledAtMs)||!time(notBeforeMs)||
        startedAtMs>scheduledAtMs||scheduledAtMs>=notBeforeMs||reservedAt<notBeforeMs||
        (consumedAtMs!==null&&consumedAtMs<reservedAt))return blocked();
      const events=await q.query<Event>(`select event_id::text,occurred_at,event_kind,reason_code
        from incident_operation_events where correlation_id=$1
        order by occurred_at desc,event_id desc limit 3`,[p.correlationId]);
      const [schedule,failure,earlier]=events;
      const failureAtMs=failure?.occurred_at?.getTime();
      if(!schedule||schedule.event_id!==p.scheduleEventId||schedule.event_kind!=='retry_scheduled'||
        schedule.reason_code!=='verified_safe_transient_failure'||schedule.occurred_at?.getTime()!==scheduledAtMs||
        !failure||failure.event_id!==p.failureEventId||failure.event_kind!=='confirmed_failure'||
        failure.reason_code!=='confirmed_failure'||!time(failureAtMs)||failureAtMs<startedAtMs||
        failureAtMs>=scheduledAtMs||(earlier&&earlier.occurred_at?.getTime()===failureAtMs))return blocked();
      const prior=await q.one<{event_id:string}>(`select event_id::text from incident_operation_events
        where correlation_id=$1 and (event_kind='retry_attempted'
          or (event_kind='retry_scheduled' and event_id<>$2)) limit 1`,[p.correlationId,p.scheduleEventId]);
      if(prior)return blocked();
      const ref:Ref={correlationId:p.correlationId,failureEventId:p.failureEventId,
        scheduleEventId:p.scheduleEventId,failureAtMs,scheduledAtMs,notBeforeMs,startedAtMs};
      if(await policy.authorizeLaunchLocked(q,{...p})!==true)return blocked();
      const e=await policy.verifyLocked(q,{...ref});
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      const nowMs=clock?.at?.getTime();
      if(!e||!time(nowMs)||nowMs<reservedAt||(consumedAtMs!==null&&nowMs<consumedAtMs)||
        e.correlationId!==ref.correlationId||e.failureEventId!==ref.failureEventId||
        e.scheduleEventId!==ref.scheduleEventId||e.failureAtMs!==ref.failureAtMs||
        e.scheduledAtMs!==ref.scheduledAtMs||e.notBeforeMs!==ref.notBeforeMs||e.startedAtMs!==ref.startedAtMs||
        e.sourceKey!=='diagnostics_cleanup'||e.confirmedFailure!==true||e.explicitApproval!==true||
        e.verifiedIdempotent!==true||e.originalCutoffVerified!==true||e.sharedSourceLockEnforced!==true||
        !time(e.cutoffMs)||e.cutoffMs>startedAtMs-retentionMs||
        !time(e.validUntilMs)||e.validUntilMs<=nowMs)return blocked();
      if(consumedAtMs===null){
        const consumed=await q.one<{retry_ref_consumed_at:Date}>(`update incident_operations
          set retry_ref_consumed_at=$6 where correlation_id=$1
            and retry_ref_failure_id=$2 and retry_ref_schedule_id=$3
            and retry_ref_attempt_id=$4 and retry_ref_result_id=$5
            and retry_ref_consumed_at is null and outcome='failed'
            and disposition='schedule_retry' and retries_completed=0
          returning retry_ref_consumed_at`,
          [p.correlationId,p.failureEventId,p.scheduleEventId,p.attemptEventId,p.resultEventId,new Date(nowMs)]);
        if(consumed?.retry_ref_consumed_at?.getTime()!==nowMs)throw Error('incident_admission_conflict');
        return {status:'admitted',consumedAtMs:nowMs};
      }
      const append=async(id:string,at:Date,kind:string,reason:string)=>{
        const inserted=await q.one<{event_id:string}>(`insert into incident_operation_events
          (event_id,correlation_id,occurred_at,event_kind,reason_code) values ($1,$2,$3,$4,$5)
          on conflict(event_id) do nothing returning event_id::text`,[id,p.correlationId,at,kind,reason]);
        if(inserted?.event_id!==id)throw new Error('incident_retry_event_conflict');
      };
      await append(p.attemptEventId,new Date(nowMs),'retry_attempted','verified_safe_transient_failure');
      // Fixed verified ORIGINAL cutoff, never a new moving now()-30 days.
      // No callback can supply SQL or invoke a payment/provider action here.
      await q.query('delete from diagnostic_events where occurred_at < $1',[new Date(e.cutoffMs)]);
      const end=await q.one<{at:Date}>('select clock_timestamp() as at');
      const endMs=end?.at?.getTime();
      if(!time(endMs)||endMs<nowMs||endMs>=e.validUntilMs)throw new Error('incident_retry_expired');
      await append(p.resultEventId,new Date(endMs),'confirmed_success','confirmed_success');
      const changed=await q.one<{correlation_id:string}>(`update incident_operations
        set outcome='succeeded',disposition='none',updated_at=$2,retry_not_before=null,retries_completed=1
        where correlation_id=$1 and outcome='failed' and disposition='schedule_retry'
          and retries_completed=0 returning correlation_id::text`,[p.correlationId,new Date(endMs)]);
      if(changed?.correlation_id!==p.correlationId)throw new Error('incident_retry_projection_conflict');
      return {status:'completed'};
    });
}
