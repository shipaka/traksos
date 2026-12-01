import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden } from '../http/router.ts';
import { projectStoEmployeeWorkTime, type StoWorkEvent } from '../domain/stoEmployeeWorkTime.ts';
import { projectStoCorrectionHistory } from '../domain/stoEmployeeTimeCorrectionHistory.ts';
import { parseStoTimeCommand, type StoTimeActor } from './stoEmployeeWorkTimeStore.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const scopeSchema=z.object({stationId:id,employeeId:id,bookingId:id}).strict();
export type StoBookingTimeScope=z.infer<typeof scopeSchema>;
type Stored={revision:number;request_id:string;event:StoWorkEvent;command:unknown};
const time=z.number().int().min(0).max(8_640_000_000_000_000);
const maximumEvents=10_000, maximumBytes=4_000_000;

/** The real provider must lock and verify current membership, assignment,
 * owner epoch, session and the permitted disclosure of historical time and
 * employee stream revision. This is a read permission, not a write grant.
 * No fallback or implicit permission from a booking ID. */
export type StoBookingTimeReadGrant={ownerId:string;fromMs:number;toMs:number;observedAtMs:number};
export interface StoBookingTimeReadAuthority {
  authorize(q:Queryable,actor:StoTimeActor,scope:StoBookingTimeScope):Promise<StoBookingTimeReadGrant|null>;
}
/** Interval disclosure is a distinct, owner-only permission. A booking
 * summary grant never implies permission to inspect detailed work intervals. */
export interface StoTimeCorrectionEvidencePolicy {
  allow(q:Queryable,input:{actor:StoTimeActor;scope:StoBookingTimeScope;grant:Readonly<StoBookingTimeReadGrant>}):Promise<boolean>;
}
/** History includes sensitive historical author identities and reason text.
 * Must independently authorize disclosure of ALL such records under the
 * locked ownership/assignment epoch. Never reuse interval-only policy. */
export interface StoTimeCorrectionHistoryPolicy {
  allowHistory(q:Queryable,input:{actor:StoTimeActor;scope:StoBookingTimeScope;grant:Readonly<StoBookingTimeReadGrant>}):Promise<boolean>;
}
function validGrant(g:StoBookingTimeReadGrant|null):g is StoBookingTimeReadGrant {
  return !!g && id.safeParse(g.ownerId).success && time.safeParse(g.fromMs).success &&
    time.safeParse(g.toMs).success && time.safeParse(g.observedAtMs).success &&
    g.fromMs<=g.observedAtMs && g.observedAtMs<g.toMs;
}
export function parseStoBookingTimeScope(raw:unknown):StoBookingTimeScope {
  const result=scopeSchema.safeParse(raw);
  if(!result.success)throw bad('sto_time_read_scope');
  return result.data;
}
function checkedEvents(scope:StoBookingTimeScope,rows:readonly Stored[]):StoWorkEvent[] {
  return rows.map((row,index)=>{
    const event=row.event, c=parseStoTimeCommand(row.command);
    if(!event || row.revision!==index+1 || c.expectedRevision!==index ||
        row.request_id!==c.requestId || event.id!==c.requestId ||
        c.stationId!==scope.stationId || c.employeeId!==scope.employeeId ||
        event.stationId!==c.stationId || event.employeeId!==c.employeeId ||
        event.bookingId!==c.bookingId || event.expectedRevision!==c.expectedRevision ||
        event.action!==c.action || !id.safeParse(event.actorId).success ||
        !time.safeParse(event.recordedAtMs).success ||
        (c.action==='correct' && (event.action!=='correct' || event.reason!==c.reason ||
          !Array.isArray(event.intervals) ||
          JSON.stringify(event.intervals.map(i=>[i.startMs,i.endMs]))!==
          JSON.stringify(c.intervals.map(i=>[i.startMs,i.endMs])))))
      throw new Error('invalid STO time history');
    return event;
  });
}
/** Pure projection for one booking. Never returns other booking identities,
 * employee-wide totals, actor IDs, correction reasons or raw event data. */
export function projectStoBookingTime(scope:StoBookingTimeScope,rows:readonly Stored[]) {
  if(rows.length>maximumEvents)throw conflict('sto_time_stream_limit');
  return bookingProjection(scope,rows).summary;
}
function bookingProjection(scope:StoBookingTimeScope,rows:readonly Stored[]) {
  if(rows.length>maximumEvents)throw conflict('sto_time_stream_limit');
  const projected=projectStoEmployeeWorkTime({...scope,events:checkedEvents(scope,rows)});
  const row=projected.bookings.find(b=>b.bookingId===scope.bookingId);
  const summary={
    ...scope, revision:projected.revision,
    state:row?.state??'not_started' as const,
    recordedClosedMs:row?.recordedClosedMs??0,
    activeSinceMs:row?.activeSinceMs??null,
    startedAtMs:row?.startedAtMs??null,
    finishedAtMs:row?.finishedAtMs??null,
    corrections:row?.corrections??0,
  };
  return {summary,row};
}
export class StoEmployeeTimeBookingRead {
  constructor(private db:Db,private authority:StoBookingTimeReadAuthority) {
    if(db.driver!=='pg'||typeof authority?.authorize!=='function')
      throw new Error('STO time read requires PostgreSQL and canonical authority');
  }
  async read(actor:StoTimeActor,raw:unknown) {
    return (await this.readLocked(actor,raw)).summary;
  }
  async readCorrectionEvidence(actor:StoTimeActor,raw:unknown,policy:StoTimeCorrectionEvidencePolicy) {
    if(typeof policy?.allow!=='function')throw forbidden();
    const result=await this.readLocked(actor,raw,policy);
    if(!result.evidence)throw forbidden();
    return result.evidence;
  }
  async readCorrectionHistory(actor:StoTimeActor,raw:unknown,policy:StoTimeCorrectionHistoryPolicy) {
    if(typeof policy?.allowHistory!=='function')throw forbidden();
    const result=await this.readLocked(actor,raw,undefined,policy);
    if(!result.history)throw forbidden();
    return result.history;
  }
  private async readLocked(actor:StoTimeActor,raw:unknown,detail?:StoTimeCorrectionEvidencePolicy,
    historyPolicy?:StoTimeCorrectionHistoryPolicy) {
    const scope=parseStoBookingTimeScope(raw);
    if(!id.safeParse(actor?.user?.id).success || actor.user.status!=='active' ||
        !/^[0-9a-f]{64}$/.test(actor.sessionId))throw forbidden();
    return this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',
        ['sto-time:'+scope.stationId+':'+scope.employeeId]);
      const allowed=async()=>{
        const live=await q.one<{ok:boolean}>(`select true as ok from service_centers sc
          join service_bookings b on b.center_id=sc.id
          join users owner on owner.id=sc.owner_id
          join users a on a.id=$3
          join users employee on employee.id=$4
          join sessions s on s.user_id=a.id and s.token_hash=$5
          where sc.id=$1 and b.id=$2 and s.expires_at>clock_timestamp()
          and (a.id=employee.id or (a.id=owner.id and 'service'=any(a.roles)))
          and owner.status='active' and owner.deleted_at is null and owner.delete_requested_at is null and owner.admin_preview_until is null
          and a.status='active' and a.deleted_at is null and a.delete_requested_at is null and a.admin_preview_until is null
          and employee.status='active' and employee.deleted_at is null and employee.delete_requested_at is null and employee.admin_preview_until is null
          for share of sc,b,owner,a,employee,s`,
          [scope.stationId,scope.bookingId,actor.user.id,scope.employeeId,actor.sessionId]);
        if(live?.ok!==true)throw forbidden();
        const grant=await this.authority.authorize(q,actor,scope);
        if(!validGrant(grant))throw forbidden();
        if(detail||historyPolicy){
          if(actor.user.id===scope.employeeId||actor.user.id!==grant.ownerId||
              !actor.user.roles.includes('service')||
              (detail&&await detail.allow(q,{actor,scope,grant:Object.freeze({...grant})})!==true)||
              (historyPolicy&&await historyPolicy.allowHistory(q,{actor,scope,grant:Object.freeze({...grant})})!==true))
            throw forbidden();
          // A slow interval policy may outlive the accepted grant or session.
          // Recheck the locked scope and current DB clock before proceeding.
          const checked=await this.authority.authorize(q,actor,scope);
          if(!validGrant(checked)||checked.ownerId!==grant.ownerId||
              checked.fromMs!==grant.fromMs||checked.toMs!==grant.toMs||
              checked.observedAtMs<grant.observedAtMs)throw forbidden();
          return checked;
        }
        return grant;
      };
      // Authorize before probing history, even for an empty stream.
      const grant=await allowed();
      const keys=[scope.stationId,scope.employeeId];
      const stats=await q.one<{n:string;bytes:string}>(`select count(*)::text as n,
        coalesce(sum(octet_length(event::text)+octet_length(command::text)),0)::text as bytes
        from sto_employee_work_time_events where station_id=$1 and employee_id=$2`,keys);
      const n=Number(stats?.n), bytes=Number(stats?.bytes);
      if(!stats||!/^\d+$/.test(stats.n)||!/^\d+$/.test(stats.bytes)||
          !Number.isSafeInteger(n)||n<0||n>maximumEvents||
          !Number.isSafeInteger(bytes)||bytes<0||bytes>maximumBytes)
        throw conflict('sto_time_stream_limit');
      const rows=await q.query<Stored>(`select revision,request_id,event,command
        from sto_employee_work_time_events where station_id=$1 and employee_id=$2
        order by revision limit 10001`,keys);
      if(rows.length!==n)throw new Error('incomplete STO time history');
      const {summary,row:booking}=bookingProjection(scope,rows);
      // Do not disclose work outside the exact accepted historical window.
      // Check even superseded correction evidence, not just projected intervals.
      for(const row of rows) {
        const e=row.event;
        if(e.bookingId!==scope.bookingId)continue;
        if(e.recordedAtMs<grant.fromMs||e.recordedAtMs>grant.observedAtMs||
            e.recordedAtMs>=grant.toMs|| (e.action==='correct' &&
              e.intervals.some(i=>i.startMs<grant.fromMs||i.endMs>grant.observedAtMs||i.endMs>grant.toMs)))
          throw forbidden();
      }
      // Derive the journal under the same lock, before final authorization.
      // No history payload is produced for summary or interval-only requests.
      const history=historyPolicy?projectStoCorrectionHistory(scope,checkedEvents(scope,rows)):null;
      // Recheck current read authority and database-clock session after projection.
      const finalGrant=await allowed();
      if(finalGrant.ownerId!==grant.ownerId||finalGrant.fromMs!==grant.fromMs||
          finalGrant.toMs!==grant.toMs||finalGrant.observedAtMs<grant.observedAtMs)throw forbidden();
      if(!detail)return {summary,evidence:null,history};
      if(!booking||booking.state!=='finished'||booking.finishedAtMs===null)
        throw conflict('sto_time_correction_not_finished');
      // The write contract accepts at most 256 replacement intervals.
      // Never truncate the current basis to make it fit.
      if(booking.intervals.length>256)throw conflict('sto_time_correction_basis_limit');
      const evidence={
        ...scope,revision:summary.revision,finishedAtMs:booking.finishedAtMs,
        recordedClosedMs:booking.recordedClosedMs,corrections:booking.corrections,
        intervals:booking.intervals.map(i=>({startMs:i.startMs,endMs:i.endMs})),
        allowedFromMs:grant.fromMs,
      };
      return {summary,evidence,history};
    });
  }
}
