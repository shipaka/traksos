import type {Queryable} from '../db/index.ts';
import type {LeaseCalendarSession} from './fleetLeaseCalendar.ts';

const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);

/** Non-locking preflight, not a grant. Repeat after acquiring canonical locks. */
export async function fleetLeaseRootOwnerPreflight(q:Queryable,c:LeaseCalendarSession):Promise<boolean>{
  if(!c||!uuid(c.actorId)||!hash(c.sessionHash))return false;
  const row=await q.one<{allowed:boolean}>(`
    select exists(select 1 from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.user_id=$2::uuid and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.owner_id is null
        and u.roles=array['client']::text[]) as allowed
  `,[c.sessionHash,c.actorId]);
  return row?.allowed===true;
}

/** Additional #345 staged organization boundary. Must be called only after
 * independent server scope selection; does not establish legal-party rights.
 * No guess from owner_id and no fallback when the staged schema is absent.
 */
export async function lockFleetLeaseOrganization(q:Queryable,organizationId:string,actorId:string):Promise<boolean>{
  if(!uuid(organizationId)||!uuid(actorId))return false;
  const rows=await q.query<{organization_id:string}>(
    "select id::text as organization_id from fleet_organizations where id=$1::uuid "+
    "and created_by=$2::uuid for update",[organizationId,actorId]);
  return Array.isArray(rows)&&rows.length===1&&rows[0]?.organization_id===organizationId;
}

/** Current exact membership ID is evidence of membership, NOT a legal org,
 * authority or vehicle epoch. The independent provider must invalidate all
 * corresponding epochs/approvals on membership and ownership transitions.
 * Write path already holds organization, vehicles and account/session locks.
 */
export async function fleetLeaseOwnerMembership(q:Queryable,organizationId:string,actorId:string,
  locked:boolean):Promise<string|null>{
  if(!uuid(organizationId)||!uuid(actorId))return null;
  const rows=await q.query<{membership_id:string}>(
    "select m.id::text as membership_id from fleet_organization_memberships m "+
    "join fleet_organizations o on o.id=m.organization_id "+
    "where o.id=$1::uuid and o.created_by=$2::uuid and m.user_id=$2::uuid "+
    "and m.member_role='owner' and m.ended_at is null "+
    "order by m.id limit 2"+(locked?" for share of m":""),
    [organizationId,actorId]);
  return Array.isArray(rows)&&rows.length===1&&uuid(rows[0]?.membership_id)?rows[0]!.membership_id:null;
}
