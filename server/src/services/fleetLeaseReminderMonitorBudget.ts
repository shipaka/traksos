import {createHmac} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {LeaseReminderMonitorBudget} from '../http/fleetLeaseReminderAdminRoutes.ts';

type Options={key:Buffer;perActorPerMinute:number;globalPerMinute:number};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const int=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1&&n<=max;
export function createFleetLeaseReminderMonitorBudget(db:Db,o:Options):LeaseReminderMonitorBudget{
  if(db.driver!=='pg'||!Buffer.isBuffer(o?.key)||o.key.length<32||o.key.length>64||
    !int(o.perActorPerMinute,60)||!int(o.globalPerMinute,1000)||o.perActorPerMinute>o.globalPerMinute)
    throw Error('lease reminder monitor budget policy');
  const key=Buffer.from(o.key),actorLimit=o.perActorPerMinute,globalLimit=o.globalPerMinute;
  const digest=(domain:string)=>createHmac('sha256',key).update(domain).digest('hex');
  const global=digest('lease-reminder-monitor-global-v1');
  async function reserve(q:Queryable,scope:string,bucket:string,limit:number){
    const rows=await q.query<{used:number}>(`insert into fleet_lease_reminder_monitor_budget(scope_key,bucket,used)
      values($1,$2::bigint,1) on conflict(scope_key,bucket) do update
      set used=fleet_lease_reminder_monitor_budget.used+1
      where fleet_lease_reminder_monitor_budget.used<$3 returning used`,[scope,bucket,limit]);
    if(!Array.isArray(rows)||rows.length!==1||!int(rows[0]?.used,limit))throw Error('monitor budget denied');
  }
  return {async consume(actorId){
    if(!uuid(actorId))return false;
    try{return await db.tx(async q=>{
      await q.query("set local statement_timeout = '1500ms'");
      await q.query("set local lock_timeout = '500ms'");
      const r=await q.one<{bucket:string}>('select floor(extract(epoch from clock_timestamp())/60)::bigint::text as bucket');
      if(typeof r?.bucket!=='string'||!/^[1-9][0-9]{0,11}$/.test(r.bucket))throw Error('monitor clock unavailable');
      await reserve(q,global,r.bucket,globalLimit);
      await reserve(q,digest('lease-reminder-monitor-actor-v1:'+actorId),r.bucket,actorLimit);
      return true;
    });}catch{return false;}
  }};
}
