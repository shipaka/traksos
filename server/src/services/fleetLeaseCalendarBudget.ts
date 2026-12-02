import {createHmac} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {LeaseCalendarHttpBudget} from '../http/fleetLeaseCalendarRoutes.ts';

export interface LeaseCalendarBudgetPolicy {
  // Same dedicated stable secret and limits on all server instances.
  // Never take these values from a request. No fallback secret.
  key:Buffer;perActorPerMinute:number;globalPerMinute:number;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const cap=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1&&n<=max;
class BudgetDenied extends Error{}
async function reserve(q:Queryable,scope:'global'|'actor',key:string,bucket:string,limit:number){
  const rows=await q.query<{used:number}>(`
    insert into fleet_lease_calendar_budget(scope,identity_key,bucket,used)
    values($1,$2,$3::bigint,1)
    on conflict(scope,identity_key,bucket) do update
      set used=fleet_lease_calendar_budget.used+1
      where fleet_lease_calendar_budget.used<$4
    returning used`,[scope,key,bucket,limit]);
  if(!Array.isArray(rows)||rows.length!==1||!cap(rows[0]?.used,limit))throw new BudgetDenied();
}
export function createFleetLeaseCalendarBudget(db:Db,policy:LeaseCalendarBudgetPolicy):LeaseCalendarHttpBudget{
  if(db.driver!=='pg'||!policy||!Buffer.isBuffer(policy.key)||policy.key.length<32||
    policy.key.length>64||!cap(policy.perActorPerMinute,120)||
    !cap(policy.globalPerMinute,10000)||policy.perActorPerMinute>policy.globalPerMinute)
    throw Error('Lease calendar budget policy unavailable');
  const key=Buffer.from(policy.key),actorLimit=policy.perActorPerMinute,globalLimit=policy.globalPerMinute;
  return {async consume(actorId,operation){
    if(operation!=='lease-calendar-read'||!uuid(actorId))return false;
    const identity=createHmac('sha256',key).update('fleet-lease-calendar-actor-v1:'+actorId).digest('hex');
    try{
      return await db.tx(async q=>{
        await q.query("set local statement_timeout = '1500ms'");
        await q.query("set local lock_timeout = '500ms'");
        // One database-clock bucket for both reservations. UTC epoch minutes.
        const row=await q.one<{bucket:string}>(`
          select floor(extract(epoch from clock_timestamp())/60)::bigint::text as bucket
        `);
        const bucket=row?.bucket;
        if(typeof bucket!=='string'||!/^[1-9][0-9]{0,11}$/.test(bucket))throw new BudgetDenied();
        // Global first everywhere. Denied actor rolls back global reservation too.
        await reserve(q,'global','global',bucket,globalLimit);
        await reserve(q,'actor',identity,bucket,actorLimit);
        return true;
      });
    }catch{return false;}
  }};
}
