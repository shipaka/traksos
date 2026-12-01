import type { Queryable } from '../db/index.ts';
import type { StoTimeAuthority } from './stoEmployeeWorkTimeStore.ts';

type GrantInput = Parameters<StoTimeAuthority['authorize']>[1];
type LiveScope = { owner_id:string; owner_roles:string[]; actor_roles:string[] };
type Window = {
  owner_id:string; accepted_at_ms:string; from_ms:string; to_ms:string; revoked_at_ms:string|null;
};
const epoch = (s:unknown): number|null => {
  if (typeof s !== 'string' || !/^\d{1,16}$/.test(s)) return null;
  const n=Number(s);
  return Number.isSafeInteger(n) && n>=0 && n<=8_640_000_000_000_000 ? n:null;
};
function activeWindow(w:Window|null, owner:string, at:number): {from:number;to:number}|null {
  if (!w || w.owner_id!==owner || w.revoked_at_ms!==null) return null;
  const accepted=epoch(w.accepted_at_ms), from=epoch(w.from_ms), to=epoch(w.to_ms);
  if (accepted===null || from===null || to===null || from>=to || accepted>at) return null;
  const effectiveFrom=Math.max(accepted,from);
  return effectiveFrom<=at && at<to ? {from:effectiveFrom,to}:null;
}
/**
 * Candidate authority over explicit, verified, accepted grants. No grant issuer
 * or role elevation here. sessionId is the server-derived SHA-256 token hash,
 * never the client token or a client-supplied session identity.
 * All grant mutation paths must serialize with the employee stream and lock
 * canonical rows in the reviewed common order before this service can activate.
 */
export class StoEmployeeWorkTimeAuthority implements StoTimeAuthority {
  async authorize(q:Queryable, input:GrantInput):Promise<boolean> {
    const {actor,command:c,recordedAtMs:at}=input;
    const actorId=actor.user.id;
    if (!/^[0-9a-f]{64}$/.test(actor.sessionId) ||
        !Number.isSafeInteger(at) || at<0 || at>8_640_000_000_000_000) return false;
    const correction=c.action==='correct';
    if (correction ? actorId===c.employeeId : actorId!==c.employeeId) return false;
    // The existing application session, booking and center are authoritative.
    // No use of service_centers.staff, which is a skill availability map.
    const live=await q.one<LiveScope>(`select sc.owner_id, owner.roles as owner_roles, a.roles as actor_roles
      from service_centers sc join service_bookings b on b.center_id=sc.id
      join users owner on owner.id=sc.owner_id
      join users a on a.id=$3
      join users employee on employee.id=$4
      join sessions s on s.user_id=a.id and s.token_hash=$5
      where sc.id=$1 and b.id=$2 and s.expires_at>clock_timestamp()
      and owner.status='active' and owner.deleted_at is null and owner.delete_requested_at is null and owner.admin_preview_until is null
      and a.status='active' and a.deleted_at is null and a.delete_requested_at is null and a.admin_preview_until is null
      and employee.status='active' and employee.deleted_at is null and employee.delete_requested_at is null and employee.admin_preview_until is null
      for share of sc,b,owner,a,employee,s`,[c.stationId,c.bookingId,actorId,c.employeeId,actor.sessionId]);
    if (!live || !live.owner_roles.includes('service')) return false;
    // Conservative first release: only current station owner can correct
    // someone else's entry; no inferred delegated supervisor entitlement.
    if (correction && (actorId!==live.owner_id || !live.actor_roles.includes('service') ||
        !actor.user.roles.includes('service'))) return false;
    const membership=await q.one<Window>(`select owner_id,accepted_at_ms::text,from_ms::text,
      to_ms::text,revoked_at_ms::text from sto_employee_time_membership_grants
      where station_id=$1 and employee_id=$2 for share`,[c.stationId,c.employeeId]);
    const m=activeWindow(membership,live.owner_id,at);
    if (!m) return false;
    const assignment=await q.one<Window>(`select owner_id,accepted_at_ms::text,from_ms::text,
      to_ms::text,revoked_at_ms::text from sto_employee_time_booking_grants
      where station_id=$1 and employee_id=$2 and booking_id=$3 for share`,[c.stationId,c.employeeId,c.bookingId]);
    const a=activeWindow(assignment,live.owner_id,at);
    if (!a) return false;
    // Assignment must be subordinate to the accepted employment window.
    const from=Math.max(m.from,a.from),to=Math.min(m.to,a.to);
    if (at<from || at>=to) return false;
    if (correction) {
      // Domain additionally checks actual lifecycle, overlap and original finish.
      for (const i of c.intervals) if (!Number.isSafeInteger(i.startMs) ||
        !Number.isSafeInteger(i.endMs) || i.startMs<from || i.endMs>to ||
        i.endMs>at || i.startMs>=i.endMs) return false;
    }
    // A grant expires even while waiting for locks. Recheck DB clock at end.
    const still=await q.one<{ok:boolean}>(`select
      (floor(extract(epoch from clock_timestamp())*1000) >= $1::bigint
       and floor(extract(epoch from clock_timestamp())*1000) < $2::bigint
       and exists(select 1 from sessions where token_hash=$3 and user_id=$4
                  and expires_at>clock_timestamp())) as ok`,
      [from,to,actor.sessionId,actorId]);
    return still?.ok===true;
  }
}
