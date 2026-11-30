import type {Queryable} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';
import {bad,forbidden,notFound} from '../http/router.ts';
import {insuranceGroupProgress} from '../domain/insuranceGroupProgress.ts';

type Selection = Readonly<{ownerId:string;vehicleIds:readonly string[]}>;
const ownerRole=(u:Pick<AuthUser,'roles'|'owner_id'|'status'>)=>
  u.status==='active'&&u.owner_id===null&&u.roles.includes('client')&&!u.roles.includes('driver');

/** Internal PostgreSQL transaction step. Caller MUST hold the same transaction
 * through durable group creation, never use a cached selection as authorization.
 * No calls to an insurer, network, or external services under these locks.
 * Delegated users are intentionally not supported until their policy is defined.
 */
export async function lockInsuranceGroupSelection(
  q:Queryable,user:AuthUser,vehicleIds:readonly string[],maxVehicles:number,
):Promise<Selection>{
  if(!ownerRole(user))throw forbidden('Групповая заявка доступна владельцу автопарка');
  // Reuse the pure selection contract; a failed validation does not touch storage.
  try{insuranceGroupProgress({ownerId:user.id,vehicleIds,outcomes:[],maxVehicles});}
  catch{throw bad('invalid_group_selection','Проверьте список автомобилей');}
  const requested=[...vehicleIds];
  const current=await q.one<Pick<AuthUser,'roles'|'owner_id'|'status'>>(
    `select roles,owner_id,status from users
      where id=$1 and deleted_at is null and delete_requested_at is null
        and admin_preview_until is null for update`,[user.id]);
  if(!current||!ownerRole(current))throw forbidden('Учётная запись владельца недоступна');
  // Lock in canonical ID order; return selection in user's original order.
  // Missing and foreign IDs deliberately have the same error.
  const locked=await q.query<{id:string}>(
    `select id from vehicles where owner_id=$1 and id=any($2::uuid[])
      order by id for update`,[user.id,[...requested].sort()]);
  const owned=new Set(locked.map(v=>v.id));
  if(locked.length!==requested.length||requested.some(id=>!owned.has(id)))
    throw notFound('Один или несколько автомобилей недоступны');
  return Object.freeze({ownerId:user.id,vehicleIds:Object.freeze(requested)});
}
