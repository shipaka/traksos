import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type Router,type Ctx} from './router.ts';
import {liveLeaseCalendarOwner,type LeaseCalendarSession} from '../services/fleetLeaseCalendar.ts';
import type {LeasePreferenceRouteOptions} from './fleetLeaseReminderPreferenceRoutes.ts';
import type {createFleetLeasePreferenceCapability} from '../services/fleetLeasePreferenceCapability.ts';

export type LeasePreferenceCapabilityRouteOptions={
  enabled?:boolean;allowProduction?:()=>boolean;
  capability?:ReturnType<typeof createFleetLeasePreferenceCapability>;
  budget?:NonNullable<LeasePreferenceRouteOptions['budget']>;
};
const path='/api/fleet/lease-reminder-capability';
function identity(c:Ctx):LeaseCalendarSession{
  const u=c.user,h=c.req.headers.authorization;
  if(!u||typeof u.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(u.id)||
    u.status!=='active'||u.owner_id!==null||!Array.isArray(u.roles)||u.roles.length!==1||u.roles[0]!=='client'||
    typeof h!=='string'||!/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(h))throw forbidden();
  return {actorId:u.id,sessionHash:createHash('sha256').update(h.slice(7)).digest('hex')};
}
/** Default-off, not mounted. Do not activate until preference requests are
 * bound to the exact capability scope and the parent lifecycle is wired. */
export function registerFleetLeasePreferenceCapabilityRoutes(r:Router,db:Db,o:LeasePreferenceCapabilityRouteOptions={}){
  if(o.enabled!==true)return;
  const allow=o.allowProduction,capability=o.capability,budget=o.budget;
  if(db.driver!=='pg'||typeof allow!=='function'||typeof capability?.read!=='function'||
    typeof capability?.matches!=='function'||typeof budget?.consume!=='function')throw Error('lease capability HTTP dependencies');
  if(r.match('GET',path))throw Error('lease capability route collision');
  function gate(){if(allow!()!==true)throw forbidden();}
  r.get(path,true,async(c:Ctx)=>{
    gate();const who=identity(c);
    if(c.query.toString()!==''||c.rawBody!==''||(c.body!=null&&Object.keys(c.body).length>0))
      throw bad('lease_capability_query');
    if(!await liveLeaseCalendarOwner(db,who))throw forbidden();
    gate();
    if(await budget.consume(who.actorId,'lease-preference-read')!==true)throw new HttpError(429,'lease_preference_budget');
    gate();
    const result=await capability.read(who);
    gate();
    if(!result||result.actorId!==who.actorId)throw forbidden();
    // Existing standard JSON sender applies no-store. Never log the binding.
    return result;
  });
}
