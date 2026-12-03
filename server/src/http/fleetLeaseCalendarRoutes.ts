import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';
import type {createFleetLeaseCalendarCapability} from '../services/fleetLeaseCalendarCapability.ts';
import {bad,forbidden,HttpError,type Router,type Ctx} from './router.ts';
import {fleetLeaseCalendar,liveLeaseCalendarOwner,validLeaseCalendarRange,
  type LeaseCalendarAuthority,type LeaseCalendarSession} from '../services/fleetLeaseCalendar.ts';

export interface LeaseCalendarHttpBudget {
  // Durable actor and global budget; never persist bearer or raw query.
  consume(actorId:string,operation:'lease-calendar-read'):Promise<boolean>;
}
export type LeaseCalendarRouteOptions={
  enabled?:boolean;
  // Trusted live deployment policy. Sandbox or unknown must deny.
  allowProductionRead?:()=>boolean;
  authority?:LeaseCalendarAuthority;
  budget?:LeaseCalendarHttpBudget;
  capability?:ReturnType<typeof createFleetLeaseCalendarCapability>;
  includeVehicleLabels?:boolean;
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function caller(c:Ctx):LeaseCalendarSession{
  const u=c.user,header=c.req.headers.authorization;
  if(!u||!uuid(u.id)||u.status!=='active'||u.owner_id!==null||!Array.isArray(u.roles)||
    !u.roles.includes('client')||u.roles.some(r=>['driver','admin','moderator'].includes(r))||
    typeof header!=='string'||!/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(header))throw forbidden();
  return {actorId:u.id,sessionHash:createHash('sha256').update(header.slice(7)).digest('hex')};
}
export function parseLeaseCalendarQuery(query:URLSearchParams):{from:string;to:string}{
  const keys=new Set<string>();
  query.forEach((_value,key)=>{
    if(!['from','to'].includes(key)||keys.has(key))throw bad('lease_calendar_query');
    keys.add(key);
  });
  const from=query.get('from'),to=query.get('to');
  if(keys.size!==2||typeof from!=='string'||typeof to!=='string'||
    !validLeaseCalendarRange(from,to))throw bad('lease_calendar_range','Выберите период до 62 дней');
  return {from,to};
}
/** Optional registrar for the existing calendar parent. No independent screen.
 * Not mounted. Requires canonical P12-06 provider and approved durable budget.
 */
export function registerFleetLeaseCalendarRoutes(r:Router,db:Db,options:LeaseCalendarRouteOptions={}){
  if(options.enabled!==true)return;
  if(db.driver!=='pg'||typeof options.allowProductionRead!=='function'||
    typeof options.authority?.read!=='function'||typeof options.authority?.stillCurrent!=='function'||
    typeof options.budget?.consume!=='function')throw Error('Lease calendar HTTP dependencies unavailable');
  const allow=options.allowProductionRead,authority=options.authority,budget=options.budget,capability=options.capability;
  function gate(){if(allow()!==true)throw forbidden();}
  async function live(identity:LeaseCalendarSession){
    if(!await liveLeaseCalendarOwner(db,identity))throw forbidden();
  }
  r.get('/api/fleet/lease-calendar',true,async(c:Ctx)=>{
    gate();
    const identity=caller(c);
    // No actor, organization, revision or policy accepted from the request.
    if(c.rawBody!==''||c.body!=null&&Object.keys(c.body).length>0)throw bad('lease_calendar_query');
    const {from,to}=parseLeaseCalendarQuery(c.query);
    const binding=capability?.bind(identity,c.req.headers['x-traksos-lease-binding']);
    if(capability&&!binding)throw forbidden();
    await live(identity);
    gate();
    if(await budget.consume(identity.actorId,'lease-calendar-read')!==true)
      throw new HttpError(429,'lease_calendar_budget','Повторите запрос позже');
    gate();
    const result=await fleetLeaseCalendar(db,identity,from,to,binding??authority,options.includeVehicleLabels===true&&!!binding);
    await live(identity);
    gate();
    // Router's standard JSON sender must be used (cache-control: no-store).
    // An unavailable snapshot is not an empty calendar or a grant proof.
    return result;
  });
}
