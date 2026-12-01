import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, type AuthUser } from '../http/router.ts';
import { projectStoEmployeeWorkTime, type StoWorkEvent } from '../domain/stoEmployeeWorkTime.ts';

const id = z.string().uuid().refine(v => v === v.toLowerCase());
const time = z.number().int().min(0).max(8_640_000_000_000_000);
const fields = {
  stationId: id, employeeId: id, bookingId: id, requestId: id,
  expectedRevision: z.number().int().min(0).max(9999),
};
const commandSchema = z.discriminatedUnion('action', [
  z.object({ ...fields, action: z.literal('start') }).strict(),
  z.object({ ...fields, action: z.literal('pause') }).strict(),
  z.object({ ...fields, action: z.literal('resume') }).strict(),
  z.object({ ...fields, action: z.literal('finish') }).strict(),
  z.object({ ...fields, action: z.literal('correct'),
    reason: z.string().trim().min(1).max(1000),
    intervals: z.array(z.object({ startMs: time, endMs: time }).strict()).max(256),
  }).strict(),
]);
export type StoTimeCommand = z.infer<typeof commandSchema>;
export function parseStoTimeCommand(input: unknown): StoTimeCommand {
  const r = commandSchema.safeParse(input);
  if (!r.success) throw bad('sto_time_invalid_command');
  return r.data;
}
export interface StoTimeActor {
  user: AuthUser;
  // Must come from authenticated server session, never command body.
  sessionId: string;
}
type GrantInput = {
  actor: StoTimeActor; command: StoTimeCommand; bookingStatus: string;
  mode: 'append' | 'replay'; recordedAtMs: number;
};
/** Actual canonical provider MUST lock/revalidate session, membership, assignment,
 * branch, role and historical work window in this transaction. No default grant.
 * On correction verify separate supervisor permission and original employment/
 * booking window. For replay verify current authority, not old entitlement.
 * Provider must follow the common lock ordering before production composition.
 */
export interface StoTimeAuthority {
  authorize(q: Queryable, input: GrantInput): Promise<boolean>;
}
export type StoTimeStored = { revision: number; event: StoWorkEvent; command: StoTimeCommand };
const streamLimit = 10_000;
const maxStreamBytes = 4_000_000;
const active = new Set(['arrived','diagnostics','in_work','waiting_part','agreeing']);
export function stoTimeCommandKey(c: StoTimeCommand) {
  return JSON.stringify([c.stationId,c.employeeId,c.bookingId,c.requestId,c.expectedRevision,c.action,
    c.action === 'correct' ? [c.reason,c.intervals.map(i => [i.startMs,i.endMs])] : null]);
}
function buildEvent(c: StoTimeCommand, actorId: string, recordedAtMs: number): StoWorkEvent {
  const base = { id:c.requestId, stationId:c.stationId, employeeId:c.employeeId,
    bookingId:c.bookingId, expectedRevision:c.expectedRevision, actorId, recordedAtMs };
  return c.action === 'correct'
    ? { ...base, action:'correct', reason:c.reason, intervals:c.intervals }
    : { ...base, action:c.action };
}
export function exactStoTimeStored(row: StoTimeStored, c: StoTimeCommand, actorId: string) {
  try {
    const old = parseStoTimeCommand(row.command);
    const e = row.event;
    if (row.revision !== c.expectedRevision + 1 || e.actorId !== actorId ||
        stoTimeCommandKey(old) !== stoTimeCommandKey(c) || !Number.isSafeInteger(e.recordedAtMs)) return false;
    const rebuilt = buildEvent(old, actorId, e.recordedAtMs);
    // Compare canonical fields, not JSONB key order.
    return e.id === rebuilt.id && e.stationId === rebuilt.stationId &&
      e.employeeId === rebuilt.employeeId && e.bookingId === rebuilt.bookingId &&
      e.expectedRevision === rebuilt.expectedRevision && e.action === rebuilt.action &&
      (rebuilt.action !== 'correct' || (e.action === 'correct' && e.reason === rebuilt.reason &&
        JSON.stringify(e.intervals.map(i => [i.startMs,i.endMs])) ===
        JSON.stringify(rebuilt.intervals.map(i => [i.startMs,i.endMs]))));
  } catch { return false; }
}
/** Staged service; no route, DDL activation or actual authority provider. */
export class StoEmployeeWorkTimeStore {
  constructor(private db: Db, private authority: StoTimeAuthority) {
    if (db.driver !== 'pg' || !authority || typeof authority.authorize !== 'function')
      throw new Error('STO time requires PostgreSQL and canonical authority');
  }
  async append(actor: StoTimeActor, raw: unknown) {
    const command = parseStoTimeCommand(raw);
    const actorId = id.safeParse(actor?.user?.id);
    if (!actorId.success || actor.user.status !== 'active' ||
        typeof actor.sessionId !== 'string' || !actor.sessionId || actor.sessionId.length > 256)
      throw forbidden();
    if (command.action !== 'correct' && actorId.data !== command.employeeId) throw forbidden();
    return this.db.tx(async q => {
      // Cooperating writers must hold this lock for all bookings of the employee.
      await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',
        ['sto-time:' + command.stationId + ':' + command.employeeId]);
      const live = await q.one<{id:string}>(`select id from users where id=$1 and status='active'
        and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[actorId.data]);
      if (!live) throw forbidden();
      const booking = await q.one<{status:string}>(`select status from service_bookings
        where id=$1 and center_id=$2 for share`,[command.bookingId,command.stationId]);
      if (!booking) throw forbidden();
      const clock = await q.one<{ms:string}>(`select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms`);
      const recordedAtMs = Number(clock?.ms);
      if (!time.safeParse(recordedAtMs).success) throw new Error('invalid database clock');
      // Authorize before probing request keys, avoiding disclosure of prior events.
      if (await this.authority.authorize(q,{actor,command,bookingStatus:booking.status,
        mode:'replay',recordedAtMs}) !== true) throw forbidden();
      const scope = [command.stationId,command.employeeId];
      const prior = await q.one<StoTimeStored>(`select revision,event,command from sto_employee_work_time_events
        where station_id=$1 and employee_id=$2 and request_id=$3`,[...scope,command.requestId]);
      if (prior) {
        if (!exactStoTimeStored(prior,command,actorId.data)) throw conflict('sto_time_retry_mismatch');
        return { requestId:command.requestId, revision:prior.revision,
          recordedAtMs:prior.event.recordedAtMs, replayed:true };
      }
      if (await this.authority.authorize(q,{actor,command,bookingStatus:booking.status,
        mode:'append',recordedAtMs}) !== true) throw forbidden();
      if ((command.action === 'start' || command.action === 'resume') && !active.has(booking.status))
        throw conflict('sto_time_booking_not_active');
      const stats = await q.one<{n:string; bytes:string}>(`select count(*)::text as n,
        coalesce(sum(octet_length(event::text)+octet_length(command::text)),0)::text as bytes
        from sto_employee_work_time_events where station_id=$1 and employee_id=$2`,scope);
      const n = Number(stats?.n), bytes = Number(stats?.bytes);
      if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(bytes) || bytes < 0 ||
          n >= streamLimit || bytes > maxStreamBytes) throw conflict('sto_time_stream_limit');
      if (n !== command.expectedRevision) throw conflict('sto_time_revision_changed');
      const rows = await q.query<StoTimeStored>(`select revision,event,command from sto_employee_work_time_events
        where station_id=$1 and employee_id=$2 order by revision limit 10001`,scope);
      if (rows.length !== n || rows.some((r,i) => r.revision !== i+1 ||
        !exactStoTimeStored(r,r.command,r.event.actorId))) throw new Error('invalid STO time history');
      const event = buildEvent(command,actorId.data,recordedAtMs);
      // Conservative UTF-8 upper estimate for PG JSONB whitespace/escaping.
      if (bytes + 2 * Buffer.byteLength(JSON.stringify([event,command])) + 1024 > maxStreamBytes)
        throw conflict('sto_time_stream_limit');
      try {
        projectStoEmployeeWorkTime({stationId:command.stationId,employeeId:command.employeeId,
          events: [...rows.map(r => r.event),event]});
      } catch {
        throw conflict('sto_time_transition_or_overlap');
      }
      const revision = n+1;
      await q.query(`insert into sto_employee_work_time_events
        (station_id,employee_id,revision,request_id,event,command)
        values ($1,$2,$3,$4,$5::jsonb,$6::jsonb)`,
        [...scope,revision,command.requestId,JSON.stringify(event),JSON.stringify(command)]);
      return { requestId:command.requestId, revision, recordedAtMs, replayed:false };
    });
  }
}
