import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,notFound,type AuthUser} from '../http/router.ts';

const PAGE_SIZE=30;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const ownerRole=(u:AuthUser)=>u.status==='active'&&u.owner_id===null&&u.roles.includes('client')&&!u.roles.includes('driver');
async function liveOwner(q:Queryable,user:AuthUser){
  return !!await q.one(`select id from users where id=$1 and status='active'
    and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles))
    and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[user.id]);
}

/** A capability never discloses a fleet or group identifier. */
export async function insuranceGroupCapability(db:Db,user:AuthUser,maxVehicles:number){
  if(db.driver!=='pg'||!ownerRole(user)||!Number.isSafeInteger(maxVehicles)||maxVehicles<1||
    !await liveOwner(db,user))return {enabled:false as const};
  return {enabled:true as const,maxVehicles};
}

/** Discover durable drafts, including those with unavailable vehicles. No
 * applicant/agent data, vehicle IDs, retry keys, request IDs or payment state.
 * Cursor belongs to this owner; creation dates stay precise inside PostgreSQL.
 * Each page rechecks ACL; it is not a frozen multi-request snapshot.
 */
export async function listInsuranceGroups(db:Db,user:AuthUser,before:string|null=null){
  if(db.driver!=='pg'||!ownerRole(user))throw forbidden();
  if(before!==null&&!uuid(before))throw bad('invalid_group_cursor','Некорректная страница');
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read read only');
    if(!await liveOwner(q,user))throw forbidden();
    if(before&&!await q.one('select id from insurance_group_drafts where owner_id=$1 and id=$2',[user.id,before]))
      throw notFound('Страница недоступна');
    const rows=await q.query<{id:string;created_at:Date|string;vehicle_count:number}>(`
      select g.id,g.created_at,cardinality(g.vehicle_ids)::int as vehicle_count
      from insurance_group_drafts g
      where g.owner_id=$1 and ($2::uuid is null or (g.created_at,g.id)<
        (select c.created_at,c.id from insurance_group_drafts c where c.owner_id=$1 and c.id=$2))
      order by g.created_at desc,g.id desc limit $3`,[user.id,before,PAGE_SIZE+1]);
    const page=rows.slice(0,PAGE_SIZE);
    return {items:page.map(row=>({id:row.id,createdAt:new Date(row.created_at).toISOString(),
      vehicleCount:row.vehicle_count})),nextCursor:rows.length>PAGE_SIZE?page[page.length-1]!.id:null};
  });
}
