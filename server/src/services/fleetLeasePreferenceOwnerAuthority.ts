import type {Queryable} from '../db/index.ts';
import type {LeaseCalendarSession} from './fleetLeaseCalendar.ts';
import type {LeasePreferenceAuthority,LeasePreferenceScope} from './fleetLeaseReminderPreferences.ts';

/** Structural dependency on P12-06 organization boundary. Inject the actual
 * existing functions after branch integration; do not infer scope from owner_id. */
export interface LeasePreferenceOrganizationBoundary{
  preflight(q:Queryable,c:LeaseCalendarSession):Promise<boolean>;
  lockOrganization(q:Queryable,organizationId:string,actorId:string):Promise<boolean>;
  membership(q:Queryable,organizationId:string,actorId:string,locked:boolean):Promise<string|null>;
}
export type LeasePreferenceOwnerGrant={
  organizationId:string;authorityEpoch:string;recipientId:string;grantRevision:string;
  vehicles:readonly Readonly<{vehicleId:string;vehicleEpoch:string}>[];
};
export interface LeasePreferenceOwnerPolicy{
  // Independent preference authorization, not a calendar read or contract append grant.
  selectOrganization(q:Queryable,c:LeaseCalendarSession):Promise<string|null>;
  // Acquire canonical authority lock after organization, before vehicles/users.
  lockScope(q:Queryable,c:LeaseCalendarSession,organizationId:string):Promise<LeasePreferenceOwnerGrant|null>;
  // Must recheck exact independent approval, legal scope, complete vehicle epochs,
  // membership transitions, production policy and non-reused authority epoch.
  stillAuthorized(q:Queryable,c:LeaseCalendarSession,grant:Readonly<LeasePreferenceOwnerGrant>):Promise<boolean>;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validCaller=(c:LeaseCalendarSession)=>!!c&&uuid(c.actorId)&&typeof c.sessionHash==='string'&&/^[0-9a-f]{64}$/.test(c.sessionHash);
const sameCaller=(a:LeaseCalendarSession,b:LeaseCalendarSession)=>!!b&&a.actorId===b.actorId&&a.sessionHash===b.sessionHash;
const sameScope=(a:LeasePreferenceScope,b:LeasePreferenceScope)=>!!b&&a.organizationId===b.organizationId&&a.authorityEpoch===b.authorityEpoch&&a.recipientId===b.recipientId;
type Context={caller:LeaseCalendarSession;grant:Readonly<LeasePreferenceOwnerGrant>;membershipId:string;scope:LeasePreferenceScope};
async function lockVehicles(q:Queryable,c:LeaseCalendarSession,g:Readonly<LeasePreferenceOwnerGrant>){
  const ids=g.vehicles.map(v=>v.vehicleId);
  const rows=await q.query<{vehicle_id:string}>(
    "select id::text as vehicle_id from vehicles where owner_id=$1::uuid and id=any($2::uuid[]) order by id for update",[c.actorId,ids]);
  return Array.isArray(rows)&&rows.length===ids.length&&rows.every((r,i)=>r?.vehicle_id===ids[i]);
}
async function lockAccount(q:Queryable,c:LeaseCalendarSession){
  const users=await q.query<{actor_id:string}>(
    "select id::text as actor_id from users where id=$1::uuid and status='active' and deleted_at is null "+
    "and delete_requested_at is null and admin_preview_until is null and owner_id is null and roles=array['client']::text[] for update",[c.actorId]);
  if(!Array.isArray(users)||users.length!==1||users[0]?.actor_id!==c.actorId)return false;
  const sessions=await q.query<{actor_id:string}>(
    "select user_id::text as actor_id from sessions where token_hash=$1 and user_id=$2::uuid and expires_at>clock_timestamp() for update",[c.sessionHash,c.actorId]);
  return Array.isArray(sessions)&&sessions.length===1&&sessions[0]?.actor_id===c.actorId;
}
/** For the existing primary PG preference transaction only. Queryable must
 * identify one transaction attempt, never a shared pool connection wrapper.
 * Caller owns transaction rollback and feature deployment gate. */
export function createFleetLeasePreferenceOwnerAuthority(boundary:LeasePreferenceOrganizationBoundary,
  policy:LeasePreferenceOwnerPolicy):LeasePreferenceAuthority{
  if(typeof boundary?.preflight!=='function'||typeof boundary?.lockOrganization!=='function'||
    typeof boundary?.membership!=='function'||typeof policy?.selectOrganization!=='function'||
    typeof policy?.lockScope!=='function'||typeof policy?.stillAuthorized!=='function')throw Error('lease preference authority dependencies');
  const contexts=new WeakMap<Queryable,Context>();
  async function live(q:Queryable,x:Context){
    return await lockVehicles(q,x.caller,x.grant)&&await lockAccount(q,x.caller)&&
      await boundary.membership(q,x.scope.organizationId,x.caller.actorId,true)===x.membershipId&&
      await policy.stillAuthorized(q,x.caller,x.grant)===true;
  }
  return {
    async lock(q,c){
      contexts.delete(q);
      if(!validCaller(c))return null;
      const caller=Object.freeze({...c});
      if(await boundary.preflight(q,caller)!==true)return null;
      const org=await policy.selectOrganization(q,caller);
      if(!uuid(org)||await boundary.lockOrganization(q,org,caller.actorId)!==true)return null;
      const raw=await policy.lockScope(q,caller,org);
      if(!raw||raw.organizationId!==org||raw.recipientId!==caller.actorId||
        !id(raw.authorityEpoch)||!id(raw.grantRevision)||!Array.isArray(raw.vehicles)||raw.vehicles.length>5000)return null;
      const seen=new Set<string>(),vehicles:{vehicleId:string;vehicleEpoch:string}[]=[];
      for(const v of raw.vehicles){
        if(!v||!uuid(v.vehicleId)||!id(v.vehicleEpoch)||seen.has(v.vehicleId))return null;
        seen.add(v.vehicleId);vehicles.push(Object.freeze({vehicleId:v.vehicleId,vehicleEpoch:v.vehicleEpoch}));
      }
      vehicles.sort((a,b)=>a.vehicleId<b.vehicleId?-1:a.vehicleId>b.vehicleId?1:0);
      const scope=Object.freeze({organizationId:org,authorityEpoch:raw.authorityEpoch,recipientId:caller.actorId});
      const grant=Object.freeze({...scope,grantRevision:raw.grantRevision,vehicles:Object.freeze(vehicles)});
      if(!await lockVehicles(q,caller,grant)||!await lockAccount(q,caller))return null;
      const membershipId=await boundary.membership(q,org,caller.actorId,true);
      if(!uuid(membershipId))return null;
      const x={caller,grant,membershipId,scope};
      if(!await live(q,x))return null;
      contexts.set(q,x);
      return {...scope};
    },
    async stillCurrent(q,c,scope){
      const x=contexts.get(q);
      return !!x&&sameCaller(x.caller,c)&&sameScope(x.scope,scope)&&await live(q,x);
    }
  };
}
