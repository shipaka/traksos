import type {Queryable} from '../db/index.ts';
import {readPrioritizedIncidentAttention,type IncidentQueuePriorityPolicy} from './incidentRecoveryBatch.ts';
import type {AttentionRecord,AttentionSnapshot} from '../domain/ownerAttention.ts';

const LIMIT=200;
const MAX_TECH_AGE_MS=24*60*60*1000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Source='payout_reconciliation'|'technical_risk'|'manual_intervention';
type SignalRow={id:string;appeared_at:Date|string;updated_at:Date|string;priority:'normal'|'high'|'critical'};
type TechnicalRow={id:string;severity:'warning'|'critical'|null;telemetry:string;
  observed_ms:string|number|null;evaluated_ms:string|number|null};
export type OwnerAttentionExtraOptions={
  includePayoutReview?:boolean;
  includeIncidentReview?:boolean;
  // Explicit protected server configuration only; absent preserves legacy read.
  incidentRecoveryPriority?:IncidentQueuePriorityPolicy;
  // Must come from server monitoring configuration, never an HTTP parameter.
  technicalMaxAgeMs?:number;
};
const time=(x:Date|string)=>new Date(x).getTime();
const validTime=(n:number,asOf:number)=>Number.isSafeInteger(n)&&n>=0&&n<=asOf;
const unavailable=(source:Source):AttentionSnapshot=>({source,coverage:'unavailable',records:[]});
function signals(source:Source,rows:readonly SignalRow[],asOf:number):AttentionSnapshot{
  const records:AttentionRecord[]=[];
  for(const row of rows.slice(0,LIMIT)){
    const appearedAt=time(row.appeared_at),updatedAt=time(row.updated_at);
    if(!uuid.test(row.id)||!validTime(appearedAt,asOf)||!validTime(updatedAt,asOf)||appearedAt>updatedAt)continue;
    records.push({id:row.id,state:'open',priority:row.priority,appearedAt,updatedAt,dueAt:null});
  }
  // These are partial, registered signals, never complete bank/incident inventory.
  return {source,coverage:'partial',records};
}
export function projectTechnicalAttention(rows:readonly TechnicalRow[],asOf:number,maxAgeMs:number):AttentionSnapshot{
  const source='technical_risk' as const;
  if(!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>MAX_TECH_AGE_MS||!validTime(asOf,asOf))
    return unavailable(source);
  const records:AttentionRecord[]=[];
  for(const r of rows.slice(0,LIMIT)){
    const observed=r.observed_ms===null?NaN:Number(r.observed_ms);
    const evaluated=r.evaluated_ms===null?NaN:Number(r.evaluated_ms);
    if(!uuid.test(r.id)||r.telemetry!=='available'||!validTime(observed,asOf)||!validTime(evaluated,asOf)||
      observed>evaluated||asOf-observed>maxAgeMs||asOf-evaluated>maxAgeMs)continue;
    if(r.severity!=='warning'&&r.severity!=='critical')continue;
    // Use observed evaluation time, not an invented alert onset or SLA.
    records.push({id:r.id,state:'open',priority:r.severity==='critical'?'critical':'high',
      appearedAt:evaluated,updatedAt:evaluated,dueAt:null});
  }
  return {source,coverage:'partial',records};
}

/** Internal only: q belongs to the existing live-admin transaction.
 * Fixed statements against canonical registries, no request-supplied SQL.
 * Extra queries have independent READ COMMITTED snapshots. The supplied
 * observation cutoff excludes later timestamps; this is not an atomic
 * cross-source snapshot or a complete count of all financial obligations.
 */
export async function readOwnerAttentionExtraSources(q:Queryable,asOf:number,options:OwnerAttentionExtraOptions):Promise<AttentionSnapshot[]>{
  const out:AttentionSnapshot[]=[];
  if(options.includePayoutReview===true){
    const rows=await q.query<SignalRow>(`
      select p.id::text as id,p.created_at as appeared_at,
        coalesce(a.last_unknown_at,p.created_at) as updated_at,'normal' as priority
      from payouts p
      left join lateral (
        select max(l.created_at) as last_unknown_at from audit_log l
        where l.action='payout.unknown_status' and l.target=p.id::text
      ) a on true
      where p.status='failed' or (p.status='processing' and a.last_unknown_at is not null)
      order by p.created_at,p.id limit $1`,[LIMIT+1]);
    out.push(signals('payout_reconciliation',rows,asOf));
  }
  if(options.includeIncidentReview===true){
    const present=await q.one<{present:boolean}>("select to_regclass('public.incident_operations') is not null as present");
    if(!present?.present)out.push(unavailable('manual_intervention'));
    else if(options.incidentRecoveryPriority!==undefined){
      // Check the optional schema before referencing its columns. Avoid
      // executing a missing-column query in the parent's transaction.
      const schema=await q.one<{ready:boolean}>(`select count(*)=3 as ready
        from information_schema.columns where table_schema='public'
          and table_name='incident_operations'
          and column_name in ('source_key','retry_ref_consumed_at','retry_ref_attempt_id')`);
      if(schema?.ready===true)out.push(await readPrioritizedIncidentAttention(q,asOf,options.incidentRecoveryPriority));
      else{
        const rows=await q.query<SignalRow>(`
          select correlation_id::text as id,started_at as appeared_at,updated_at,'normal' as priority
          from incident_operations where disposition in ('manual_review','reconcile','schedule_retry')
            and outcome in ('failed','unknown') order by updated_at desc,correlation_id limit $1`,[LIMIT+1]);
        out.push(signals('manual_intervention',rows,asOf));
      }
    }
    else{
      const rows=await q.query<SignalRow>(`
        select correlation_id::text as id,started_at as appeared_at,updated_at,'normal' as priority
        from incident_operations
        where disposition in ('manual_review','reconcile','schedule_retry')
          and outcome in ('failed','unknown')
        order by updated_at desc,correlation_id limit $1`,[LIMIT+1]);
      out.push(signals('manual_intervention',rows,asOf));
    }
  }
  if(options.technicalMaxAgeMs!==undefined){
    const age=options.technicalMaxAgeMs;
    if(!Number.isSafeInteger(age)||age<1||age>MAX_TECH_AGE_MS)out.push(unavailable('technical_risk'));
    else{
      const present=await q.one<{present:boolean}>("select to_regclass('public.technical_alert_state') is not null as present");
      if(!present?.present)out.push(unavailable('technical_risk'));
      else{
        const rows=await q.query<TechnicalRow>(`
          select series_id::text as id,severity,telemetry,last_observed_at_ms::text as observed_ms,
            last_evaluated_at_ms::text as evaluated_ms
          from technical_alert_state
          where severity is not null
          order by case severity when 'critical' then 0 else 1 end,
            last_evaluated_at_ms desc nulls last,series_id limit $1`,[LIMIT+1]);
        out.push(projectTechnicalAttention(rows,asOf,age));
      }
    }
  }
  return out;
}
