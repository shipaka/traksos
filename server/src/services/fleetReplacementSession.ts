import type {Db} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import {sha256} from '../util.ts';

/** Revalidate the exact session used by HTTP authentication, not merely
 * another session of the same owner. Do not retain or log the raw bearer.
 */
export async function withFleetReplacementSession<T>(
  db:Db,actor:AuthUser|null,authorization:string|undefined,
  read:()=>Promise<T>,vehicleOf?:(result:T)=>string,
):Promise<T>{
  if(db.driver!=='pg'||!actor||actor.status!=='active'||
    typeof authorization!=='string'||!authorization.startsWith('Bearer ')||
    authorization.length<=7||authorization.length>519)throw forbidden();
  const hash=sha256(authorization.slice(7));
  // Capture identity as authenticated at HTTP entry. A change to this
  // account's roles, phone or organization invalidates the response.
  const identity=[hash,actor.id,actor.phone,[...actor.roles],actor.owner_id];
  async function check(vehicleId?:string){
    const row=await db.one<{id:string}>(`
      select u.id from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.expires_at>now() and u.id=$2
        and u.phone=$3 and u.roles=$4::text[]
        and u.owner_id is not distinct from $5::uuid and u.status='active'
        and u.deleted_at is null and u.delete_requested_at is null
        and (u.admin_preview_until is null or u.admin_preview_until>now())
        ${vehicleId===undefined?'':`and u.owner_id is null
          and 'client'=any(u.roles) and not ('driver'=any(u.roles))
          and u.admin_preview_until is null
          and exists(select 1 from vehicles v where v.id=$6 and v.owner_id=u.id)`}
      `,vehicleId===undefined?identity:[...identity,vehicleId]);
    if(row?.id!==actor!.id)throw forbidden('Доступ или сессия больше не действуют');
  }
  await check();
  const result=await read();
  // For a financial response, check session and exact vehicle owner in the
  // same fresh statement after the historical snapshot has closed.
  await check(vehicleOf?.(result));
  return result;
}
