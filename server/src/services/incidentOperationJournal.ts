// #335: trusted internal lifecycle writer. Never execute an external action here.
import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';

const components = ['web','android','backend','orders','payments','payouts','refunds','sms',
  'push','telephony','insurance','external_api','worker'] as const;
type Component = typeof components[number];
type SourceKey = 'diagnostics_cleanup';
type Outcome = 'pending' | 'succeeded' | 'failed' | 'unknown';
type Observation = Exclude<Outcome,'pending'>;
type Result = 'recorded' | 'duplicate';
type Operation = {
  correlation_id: string; component: Component; operation_kind: 'financial' | 'other'; source_key:SourceKey|null;
  started_at: Date; deadline_at: Date; updated_at: Date; outcome: Outcome; disposition: string;
};
type Event = {correlation_id:string; occurred_at:Date; event_kind:string; reason_code:string};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function checkId(id:string) {
  if (typeof id !== 'string' || !uuid.test(id)) throw new Error('incident_invalid_id');
}
function date(ms:number):Date {
  if (!Number.isSafeInteger(ms) || ms < 0 || ms > 253402300799999)
    throw new Error('incident_invalid_time');
  return new Date(ms);
}
async function get(q:Queryable,id:string) {
  return q.one<Operation>('select * from incident_operations where correlation_id=$1 for update',[id]);
}
async function existingEvent(q:Queryable,id:string,correlation:string,at:Date,kind:string,reason:string) {
  const row=await q.one<Event>('select correlation_id,occurred_at,event_kind,reason_code from incident_operation_events where event_id=$1',[id]);
  if (!row) return false;
  if (row.correlation_id!==correlation || row.occurred_at.getTime()!==at.getTime() ||
      row.event_kind!==kind || row.reason_code!==reason) throw new Error('incident_event_conflict');
  return true;
}
async function append(q:Queryable,id:string,correlation:string,at:Date,kind:string,reason:string):Promise<Result> {
  const inserted=await q.one<{event_id:string}>(`insert into incident_operation_events
    (event_id,correlation_id,occurred_at,event_kind,reason_code) values ($1,$2,$3,$4,$5)
    on conflict(event_id) do nothing returning event_id`,[id,correlation,at,kind,reason]);
  if (inserted) return 'recorded';
  if (await existingEvent(q,id,correlation,at,kind,reason)) return 'duplicate';
  throw new Error('incident_event_conflict');
}

export class IncidentOperationJournal {
  constructor(private db:Db) {}

  // IDs and observation times must be stable across delivery retries.
  async start(p:{correlationId:string; eventId:string; component:Component;
    operationKind:'financial'|'other'; sourceKey?:SourceKey; startedMs:number; deadlineMs:number}):Promise<Result> {
    checkId(p.correlationId); checkId(p.eventId);
    const started=date(p.startedMs), deadline=date(p.deadlineMs);
    if (!components.includes(p.component) || !['financial','other'].includes(p.operationKind) ||
        (['payments','payouts','refunds'].includes(p.component) && p.operationKind!=='financial') ||
        (p.sourceKey!==undefined && (p.sourceKey!=='diagnostics_cleanup'||p.component!=='worker'||p.operationKind!=='other')) ||
        p.deadlineMs<p.startedMs) throw new Error('incident_invalid_operation');
    return this.db.tx(async q=>{
      const inserted=await q.one<{correlation_id:string}>(`insert into incident_operations
        (correlation_id,component,operation_kind,started_at,deadline_at,updated_at,source_key)
        values ($1,$2,$3,$4,$5,$4,$6) on conflict(correlation_id) do nothing returning correlation_id`,
        [p.correlationId,p.component,p.operationKind,started,deadline,p.sourceKey??null]);
      const row=await get(q,p.correlationId);
      if (!row || row.component!==p.component || row.operation_kind!==p.operationKind ||
          row.source_key!==(p.sourceKey??null) || row.started_at.getTime()!==p.startedMs || row.deadline_at.getTime()!==p.deadlineMs)
        throw new Error('incident_operation_conflict');
      if (!inserted) {
        if (await existingEvent(q,p.eventId,p.correlationId,started,'started','started')) return 'duplicate';
        throw new Error('incident_operation_conflict');
      }
      if (await append(q,p.eventId,p.correlationId,started,'started','started')!=='recorded')
        throw new Error('incident_event_conflict');
      return 'recorded';
    });
  }

  // Only trusted server adapters may confirm an outcome. No inference from
  // network errors, and no retry scheduling until a replay adapter is verified.
  async observe(p:{correlationId:string; eventId:string; atMs:number; outcome:Observation}):Promise<Result> {
    checkId(p.correlationId); checkId(p.eventId);
    const at=date(p.atMs);
    if (!['succeeded','failed','unknown'].includes(p.outcome)) throw new Error('incident_invalid_outcome');
    return this.db.tx(async q=>{
      const row=await get(q,p.correlationId);
      if (!row) throw new Error('incident_operation_missing');
      const kind=p.outcome==='succeeded'?'confirmed_success':p.outcome==='failed'?'confirmed_failure':'outcome_unknown';
      const reason=p.outcome==='succeeded'?'confirmed_success':
        row.operation_kind==='financial'?'financial_outcome_requires_verification':
        p.outcome==='failed'?'confirmed_failure':'unconfirmed_outcome';
      if (await existingEvent(q,p.eventId,p.correlationId,at,kind,reason)) return 'duplicate';
      if (p.atMs<row.updated_at.getTime()) throw new Error('incident_stale_observation');
      if (row.outcome!=='pending' && !(row.outcome==='unknown' && p.outcome!=='unknown'))
        throw new Error('incident_invalid_transition');
      const disposition=p.outcome==='succeeded'?'none':row.operation_kind==='financial'?'reconcile':'manual_review';
      if (await append(q,p.eventId,p.correlationId,at,kind,reason)!=='recorded')
        throw new Error('incident_event_conflict');
      await q.query(`update incident_operations set outcome=$2,disposition=$3,updated_at=$4,
        retry_not_before=null where correlation_id=$1`,[p.correlationId,p.outcome,disposition,at]);
      return 'recorded';
    });
  }

  // One bounded batch, safe for concurrent workers; no timer is started here.
  // Expiration means UNKNOWN, never confirmed failure or permission to replay.
  async sweepExpired(nowMs:number,limit=100):Promise<number> {
    const now=date(nowMs);
    if (!Number.isInteger(limit)||limit<1||limit>500) throw new Error('incident_invalid_limit');
    return this.db.tx(async q=>{
      const rows=await q.query<Operation>(`select * from incident_operations
        where outcome='pending' and disposition='wait' and deadline_at <= $1 and updated_at <= $1
        order by deadline_at,correlation_id limit $2 for update skip locked`,[now,limit]);
      for (const row of rows) {
        const financial=row.operation_kind==='financial';
        if (await append(q,randomUUID(),row.correlation_id,now,'deadline_elapsed',
          financial?'financial_outcome_requires_verification':'deadline_elapsed')!=='recorded')
          throw new Error('incident_event_conflict');
        await q.query(`update incident_operations set outcome='unknown',disposition=$2,updated_at=$3
          where correlation_id=$1`,[row.correlation_id,financial?'reconcile':'manual_review',now]);
      }
      return rows.length;
    });
  }
}
