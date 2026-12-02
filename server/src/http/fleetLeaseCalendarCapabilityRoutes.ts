import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type Router,type Ctx} from './router.ts';
import {liveLeaseCalendarOwner} from '../services/fleetLeaseCalendar.ts';
import type {createFleetLeaseCalendarCapability} from '../services/fleetLeaseCalendarCapability.ts';
import type {LeaseCalendarHttpBudget} from './fleetLeaseCalendarRoutes.ts';

export function registerFleetLeaseCalendarCapabilityRoutes(r:Router,db:Db,o:{
  capability:ReturnType<typeof createFleetLeaseCalendarCapability>;allow:()=>boolean;budget:LeaseCalendarHttpBudget
}){
  const path='/api/fleet/lease-calendar-capability';
  if(r.match('GET',path))throw Error('Fleet lease calendar capability collision');
  r.get(path,true,async(c:Ctx)=>{
    if(o.allow()!==true)throw forbidden();
    const u=c.user,h=c.req.headers.authorization;
    if(!u||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(u.id)||u.status!=='active'||u.owner_id!==null||
      !Array.isArray(u.roles)||u.roles.length!==1||u.roles[0]!=='client'||typeof h!=='string'||!/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(h))throw forbidden();
    if(c.query.toString()!==''||c.rawBody!==''||(c.body!=null&&Object.keys(c.body).length>0))throw bad('lease_calendar_capability_query');
    const who={actorId:u.id,sessionHash:createHash('sha256').update(h.slice(7)).digest('hex')};
    if(!await liveLeaseCalendarOwner(db,who)||o.allow()!==true)throw forbidden();
    if(await o.budget.consume(who.actorId,'lease-calendar-read')!==true)throw new HttpError(429,'lease_calendar_budget');
    if(o.allow()!==true)throw forbidden();
    const result=await o.capability.read(who);
    if(!result||result.actorId!==who.actorId||o.allow()!==true)throw forbidden();
    return result;
  });
}
