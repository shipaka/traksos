import type { Queryable } from '../db/index.ts';
import type { StoTimeActor } from './stoEmployeeWorkTimeStore.ts';
import type { StoBookingTimeReadAuthority, StoBookingTimeScope, StoBookingTimeReadGrant } from './stoEmployeeTimeBookingRead.ts';

type Live={owner_id:string;owner_roles:string[];actor_roles:string[]};
type GrantRow={owner_id:string;accepted_at_ms:string;from_ms:string;to_ms:string;revoked_at_ms:string|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ms=(s:unknown):number|null=>{
  if(typeof s!=='string'||!/^\d{1,16}$/.test(s))return null;
  const n=Number(s);
  return Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000?n:null;
};
function window(row:GrantRow|null,ownerId:string) {
  if(!row||row.owner_id!==ownerId||row.revoked_at_ms!==null)return null;
  const accepted=ms(row.accepted_at_ms),from=ms(row.from_ms),to=ms(row.to_ms);
  if(accepted===null||from===null||to===null||from>=to||accepted>=to)return null;
  return {accepted,from:Math.max(accepted,from),to};
}
/** Explicit policy decision for historical work and the employee-wide optimistic
 * revision. A grant to perform work is NOT sufficient to disclose either.
 * The provider must verify the exact immutable ownership/membership epoch,
 * historical access rights and revision disclosure under the same transaction. */
export interface StoBookingTimeDisclosurePolicy {
  allow(q:Queryable,input:{
    actor:StoTimeActor;scope:StoBookingTimeScope;ownerId:string;
    membershipAcceptedAtMs:number;assignmentAcceptedAtMs:number;
    fromMs:number;toMs:number;observedAtMs:number;
  }):Promise<boolean>;
}
export class StoEmployeeTimeBookingReadAuthority implements StoBookingTimeReadAuthority {
  constructor(private policy:StoBookingTimeDisclosurePolicy) {
    if(typeof policy?.allow!=='function')throw new Error('STO time read disclosure policy required');
  }
  async authorize(q:Queryable,actor:StoTimeActor,scope:StoBookingTimeScope):Promise<StoBookingTimeReadGrant|null> {
    const actorId=actor?.user?.id;
    if(!uuid.test(actorId??'')||actor.user.status!=='active'||!(/^[0-9a-f]{64}$/).test(actor.sessionId)||
       ![scope.stationId,scope.employeeId,scope.bookingId].every(v=>uuid.test(v)))return null;
    // Caller holds the same station/employee transaction lock as T2/T4.
    const live=await q.one<Live>(`select sc.owner_id,owner.roles as owner_roles,a.roles as actor_roles
      from service_centers sc join service_bookings b on b.center_id=sc.id
      join users owner on owner.id=sc.owner_id join users a on a.id=$3
      join users employee on employee.id=$4
      join sessions s on s.user_id=a.id and s.token_hash=$5
      where sc.id=$1 and b.id=$2 and s.expires_at>clock_timestamp()
      and owner.status='active' and owner.deleted_at is null and owner.delete_requested_at is null and owner.admin_preview_until is null
      and a.status='active' and a.deleted_at is null and a.delete_requested_at is null and a.admin_preview_until is null
      and employee.status='active' and employee.deleted_at is null and employee.delete_requested_at is null and employee.admin_preview_until is null
      for share of sc,b,owner,a,employee,s`,[scope.stationId,scope.bookingId,actorId,scope.employeeId,actor.sessionId]);
    if(!live||!uuid.test(live.owner_id)||!Array.isArray(live.owner_roles)||!live.owner_roles.includes('service')||
        (actorId!==scope.employeeId&&(actorId!==live.owner_id||
          !Array.isArray(live.actor_roles)||!live.actor_roles.includes('service')||
          !actor.user.roles.includes('service'))))return null;
    const ownerId=live.owner_id;
    const membership=window(await q.one<GrantRow>(`select owner_id,accepted_at_ms::text,from_ms::text,
      to_ms::text,revoked_at_ms::text from sto_employee_time_membership_grants
      where station_id=$1 and employee_id=$2 for share`,[scope.stationId,scope.employeeId]),ownerId);
    if(!membership)return null;
    const assignment=window(await q.one<GrantRow>(`select owner_id,accepted_at_ms::text,from_ms::text,
      to_ms::text,revoked_at_ms::text from sto_employee_time_booking_grants
      where station_id=$1 and employee_id=$2 and booking_id=$3 for share`,
      [scope.stationId,scope.employeeId,scope.bookingId]),ownerId);
    if(!assignment||assignment.accepted<membership.accepted)return null;
    const fromMs=Math.max(membership.from,assignment.from),toMs=Math.min(membership.to,assignment.to);
    if(fromMs>=toMs)return null;
    async function clock() {
      const row=await q.one<{at_ms:string;session_ok:boolean}>(`select
        floor(extract(epoch from clock_timestamp())*1000)::bigint::text as at_ms,
        exists(select 1 from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp()) as session_ok`,
        [actor.sessionId,actorId]);
      const at=ms(row?.at_ms);
      return row?.session_ok===true&&at!==null&&fromMs<=at&&at<toMs?at:null;
    }
    const before=await clock();
    if(before===null)return null;
    if(await this.policy.allow(q,{actor,scope,ownerId,membershipAcceptedAtMs:membership.accepted,
      assignmentAcceptedAtMs:assignment.accepted,fromMs,toMs,observedAtMs:before})!==true)return null;
    const after=await clock();
    if(after===null||after<before)return null;
    return {ownerId,fromMs,toMs,observedAtMs:after};
  }
}
