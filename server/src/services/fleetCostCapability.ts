import {z} from 'zod';
import type {Db} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';

const uuid=z.string().uuid().refine(s=>s===s.toLowerCase());
// Visibility hint only. The report still checks the owner and selected vehicles
// in its own read-only snapshot. No financial or vehicle data is exposed here.
export async function fleetCostCapability(db:Db,enabled:boolean,actor:AuthUser|null):Promise<{enabled:boolean}>{
  if(enabled!==true||db.driver!=='pg'||!actor||actor.status!=='active'||
    actor.owner_id!==null||!actor.roles.includes('client')||actor.roles.includes('driver')||
    !uuid.safeParse(actor.id).success)return {enabled:false};
  const match=await db.one<{eligible:boolean}>(`
    select exists(select 1 from users u
      where u.id=$1 and u.status='active' and 'client'=any(u.roles)
        and not ('driver'=any(u.roles)) and u.owner_id is null
        and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null
        and exists(select 1 from vehicles v where v.owner_id=u.id)
    ) as eligible`,[actor.id]);
  return {enabled:match?.eligible===true};
}
