// #335: internal admin read model over durable operation incidents, not HTTP logs.
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,notFound,type AuthUser} from '../http/router.ts';

const components=['web','android','backend','orders','payments','payouts','refunds',
  'sms','push','telephony','insurance','external_api','worker'] as const;
type Component=typeof components[number];
type Scope='open'|'history';
type OperationRow={
  correlation_id:string;component:Component;operation_kind:'financial'|'other';
  started_at:Date;deadline_at:Date;updated_at:Date;outcome:string;disposition:string;
  retries_completed:number;retry_not_before:Date|null;
};
type CountedOperationRow=OperationRow & {matching_count:string};
type EventRow={event_id:string;occurred_at:Date;event_kind:string;reason_code:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const columns=`o.correlation_id,o.component,o.operation_kind,o.started_at,o.deadline_at,
  o.updated_at,o.outcome,o.disposition,o.retries_completed,o.retry_not_before`;
const open="o.disposition in ('manual_review','reconcile','schedule_retry')";
const incident=`(${open} or exists(select 1 from incident_operation_events e
  where e.correlation_id=o.correlation_id and e.event_kind in
    ('confirmed_failure','outcome_unknown','deadline_elapsed','reconciliation_required','retry_scheduled')))`;
function checkLimit(limit:number){
  if(!Number.isInteger(limit)||limit<1||limit>200)throw bad('incident_invalid_limit');
}
async function requireAdmin(q:Queryable,actor:AuthUser){
  if(actor.status!=='active'||!actor.roles.includes('admin')||!uuid.test(actor.id))throw forbidden();
  const live=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
    and deleted_at is null and 'admin'=any(roles)
    and (admin_preview_until is null or admin_preview_until>now()) for share`,[actor.id]);
  if(!live)throw forbidden();
}
function project(r:OperationRow){
  return {correlationId:r.correlation_id,component:r.component,operationKind:r.operation_kind,
    startedAt:r.started_at.toISOString(),deadlineAt:r.deadline_at.toISOString(),
    updatedAt:r.updated_at.toISOString(),outcome:r.outcome,disposition:r.disposition,
    retriesCompleted:r.retries_completed,retryNotBefore:r.retry_not_before?.toISOString()??null};
}

/** Authenticated actor must come from the existing server session, never a request body.
 * No external endpoint or UI is registered by this module. History includes open
 * incidents and past observed incidents; ordinary successful/pending work is excluded.
 * Bounded latest list, not a full export, nor a count of all platform errors.
 */
export class IncidentAdminRead {
  constructor(private db:Db){}
  async list(actor:AuthUser,opts:{scope:Scope;component?:Component;correlationId?:string;limit?:number}){
    const limit=opts.limit??100;checkLimit(limit);
    if(!['open','history'].includes(opts.scope)||
       (opts.component!==undefined&&!components.includes(opts.component))||
       (opts.correlationId!==undefined&&!uuid.test(opts.correlationId)))throw bad('incident_invalid_filter');
    return this.db.tx(async q=>{
      await requireAdmin(q,actor);
      // Window count and page are evaluated in the same SQL statement/snapshot.
      // The count covers only the selected registered-operation filters.
      const rows=await q.query<CountedOperationRow>(`select ${columns},(count(*) over())::text as matching_count from incident_operations o
        where ${opts.scope==='open'?open:incident}
          and ($1::text is null or o.component=$1)
          and ($2::uuid is null or o.correlation_id=$2)
        order by o.updated_at desc,o.correlation_id desc limit $3`,
        [opts.component??null,opts.correlationId??null,limit+1]);
      const matchingCount=rows.length===0?0:Number(rows[0]!.matching_count);
      if(!Number.isSafeInteger(matchingCount)||matchingCount<rows.length||
        rows.length!==Math.min(matchingCount,limit+1))throw Error('incident_invalid_count');
      return {scope:opts.scope,items:rows.slice(0,limit).map(project),matchingCount,
        truncated:rows.length>limit,coverage:'registered_operations_only' as const};
    });
  }
  async detail(actor:AuthUser,correlationId:string,limit=100){
    checkLimit(limit);
    if(!uuid.test(correlationId))throw bad('incident_invalid_filter');
    return this.db.tx(async q=>{
      await requireAdmin(q,actor);
      // Same row lock order as the writer; hold a shared lock so the projection
      // and history cannot straddle a committed outcome change.
      const row=await q.one<OperationRow>(`select ${columns} from incident_operations o
        where o.correlation_id=$1 and ${incident} for share of o`,[correlationId]);
      if(!row)throw notFound();
      const events=await q.query<EventRow>(`select event_id,occurred_at,event_kind,reason_code
        from incident_operation_events where correlation_id=$1
        order by occurred_at desc,event_id desc limit $2`,[correlationId,limit+1]);
      return {operation:project(row),events:events.slice(0,limit).map(e=>({
        eventId:e.event_id,occurredAt:e.occurred_at.toISOString(),kind:e.event_kind,reason:e.reason_code})),
        truncated:events.length>limit};
    });
  }
}
