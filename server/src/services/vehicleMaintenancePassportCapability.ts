import {z} from 'zod';
import type {Db} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';

const uuid=z.string().uuid();
// This is only a visibility hint; history list and detail independently enforce
// authorization again. No history or foreign vehicle identity is returned.
export async function vehicleMaintenancePassportCapability(
  db:Db,enabled:boolean,actor:AuthUser|null,vehicleId:string,
):Promise<{enabled:boolean}>{
  if(enabled!==true||db.driver!=='pg'||!actor||actor.status!=='active'||
    actor.owner_id!==null||!actor.roles.includes('client')||actor.roles.includes('driver')||
    !uuid.safeParse(actor.id).success||!uuid.safeParse(vehicleId).success)return {enabled:false};
  const match=await db.one<{eligible:boolean}>(`
    select exists(
      select 1 from users u join vehicles v on v.owner_id=u.id
      where u.id=$1 and v.id=$2 and u.status='active'
        and 'client'=any(u.roles) and not ('driver'=any(u.roles))
        and u.owner_id is null and u.deleted_at is null
        and u.delete_requested_at is null and u.admin_preview_until is null
    ) as eligible`,[actor.id,vehicleId]);
  return {enabled:match?.eligible===true};
}
