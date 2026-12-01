import type {Db,Queryable} from '../db/index.ts';
import {projectComponentMaintenanceCalendar,type VehicleComponentPlan} from '../domain/componentMaintenanceCalendar.ts';
import type {AuthUser} from '../http/router.ts';

export interface ComponentCalendarSnapshot {
  organizationId:string;actorId:string;asOfMs:number;
  coverage:'complete'|'partial'|'unavailable';
  plans:readonly VehicleComponentPlan[];
}
/** Mandatory server-only dependency. Establish owner/org/vehicle historical
 * authority and source coverage before reading; never infer org from owner ID.
 * Return null for no access. No user-controlled plan data.
 */
export interface ComponentCalendarSource {
  readAuthorized(q:Queryable,actor:AuthUser,asOfMs:number):Promise<ComponentCalendarSnapshot|null>;
  verifyCurrent(q:Queryable,actor:AuthUser,scope:ComponentCalendarSnapshot):Promise<boolean>;
}
export async function componentMaintenanceCalendar(db:Db,actor:AuthUser,from:string,to:string,source?:ComponentCalendarSource,clock:()=>number=Date.now){
  if(!source||db.driver!=='pg'||actor.status!=='active'||actor.owner_id!==null||
    !actor.roles.includes('client')||actor.roles.includes('driver'))return undefined;
  const now=clock();
  const unavailable={status:'unavailable' as const,report:null};
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read read only');
    const active=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and deleted_at is null and delete_requested_at is null and admin_preview_until is null
      and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles))`,[actor.id]);
    if(!active)return undefined;
    const snap=await source.readAuthorized(q,actor,now);
    if(!snap||snap.actorId!==actor.id||snap.asOfMs!==now)return unavailable;
    if(snap.coverage!=='complete'||await source.verifyCurrent(q,actor,snap)!==true)return unavailable;
    const report=projectComponentMaintenanceCalendar({organizationId:snap.organizationId,from,to,asOfMs:now,plans:snap.plans});
    return {status:'available' as const,report};
  });
}
