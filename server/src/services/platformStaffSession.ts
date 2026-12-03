import type {Queryable} from '../db/index.ts';
import {HttpError,type AuthUser} from '../http/router.ts';
import {sha256} from '../util.ts';

export type StaffSessionActor=AuthUser&{sessionHash:string};
const unauthorized=()=>new HttpError(401,'unauthorized','Войдите заново');
export function bindStaffSession(actor:AuthUser,authorization:string|undefined):StaffSessionActor{
  // Only the canonical HTTP bearer accepted by the gateway. Never accept a
  // client-supplied digest, body token or query token as a session identity.
  if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization))throw unauthorized();
  return {...actor,sessionHash:sha256(authorization.slice(7))};
}
export async function requireStaffSession(q:Queryable,actor:StaffSessionActor){
  if(typeof actor.sessionHash!=='string'||!(/^[a-f0-9]{64}$/.test(actor.sessionHash)))throw unauthorized();
  // Caller first locks relevant account rows in canonical ID order. Keep
  // this lock until the enclosing report/command transaction commits.
  const row=await q.one<{ok:number}>(`select 1 as ok from sessions
    where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share`,[actor.sessionHash,actor.id]);
  if(!row||row.ok!==1)throw unauthorized();
}
export const staffInviteAttemptLimit=20;
export const staffInviteAttemptAction='platform.staff_invite_attempt';
/** Caller holds the live owner's account lock and has checked the session.
 * The admission transaction commits before resolving any recipient.
 * Count unsuccessful valid attempts too; never record their phone or ID. */
export async function reserveStaffInviteAttempt(q:Queryable,actorId:string){
  const count=await q.one<{n:string}>(`select count(*)::text as n from audit_log
    where actor_id=$1 and action=$2 and created_at>clock_timestamp()-interval '1 hour'`,[actorId,staffInviteAttemptAction]);
  if(!count||!/^\d+$/.test(count.n))throw new Error('staff quota unavailable');
  if(BigInt(count.n)>=BigInt(staffInviteAttemptLimit))throw new HttpError(429,'staff_invite_limit','Лимит приглашений исчерпан. Повторите позже.');
  await q.query('insert into audit_log(actor_id,action,target,data,created_at) values($1,$2,null,$3,clock_timestamp())',[actorId,staffInviteAttemptAction,{}]);
}
