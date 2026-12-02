import {createHmac} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {LeaseCalendarHttpBudget} from '../http/fleetLeaseCalendarRoutes.ts';
import type {LeasePreferenceRouteOptions} from '../http/fleetLeaseReminderPreferenceRoutes.ts';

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
type PreferenceOp='lease-preference-read'|'lease-preference-write';
export type LeasePreferenceBudgetPolicy=LeaseCalendarBudgetPolicy&{
  preferenceReadPerActorPerMinute:number;preferenceWritePerActorPerMinute:number;
};
function common(db:Db,policy:LeaseCalendarBudgetPolicy){
  if(db.driver!=='pg'||!policy||!Buffer.isBuffer(policy.key)||policy.key.length<32||
    policy.key.length>64||!cap(policy.perActorPerMinute,120)||
    !cap(policy.globalPerMinute,10000)||policy.perActorPerMinute>policy.globalPerMinute)
    throw Error('Lease calendar budget policy unavailable');
  const key=Buffer.from(policy.key),actorLimit=policy.perActorPerMinute,globalLimit=policy.globalPerMinute;
  const digest=(domain:string,actorId:string)=>createHmac('sha256',key).update(domain+':'+actorId).digest('hex');
  return async function consume(actorId:string,extra?:{operation:PreferenceOp;limit:number}):Promise<boolean>{
    if(!uuid(actorId))return false;
    const identity=digest('fleet-lease-calendar-actor-v1',actorId);
    try{
      return await db.tx(async q=>{
        await q.query("set local statement_timeout = '1500ms'");
        await q.query("set local lock_timeout = '500ms'");
        const row=await q.one<{bucket:string}>(`
          select floor(extract(epoch from clock_timestamp())/60)::bigint::text as bucket
        `);
        const bucket=row?.bucket;
        if(typeof bucket!=='string'||!/^[1-9][0-9]{0,11}$/.test(bucket))throw new BudgetDenied();
        // Common lock order: global, aggregate actor, then operation-specific actor.
        // Every denial throws, so no partial reservation survives.
        await reserve(q,'global','global',bucket,globalLimit);
        await reserve(q,'actor',identity,bucket,actorLimit);
        if(extra)await reserve(q,'actor',digest('fleet-lease-preference-op-v1:'+extra.operation,actorId),bucket,extra.limit);
        return true;
      });
    }catch{return false;}
  };
}
export function createFleetLeaseCalendarBudget(db:Db,policy:LeaseCalendarBudgetPolicy):LeaseCalendarHttpBudget{
  const consume=common(db,policy);
  return {async consume(actorId,operation){
    return operation==='lease-calendar-read'&&await consume(actorId);
  }};
}
/** Reuse the same durable global and aggregate actor quotas as the calendar.
 * Both registrars MUST receive identical common policy across all instances.
 * Read/write sublimits are additional, never independent aggregate allowances. */
export function createFleetLeasePreferenceBudget(db:Db,policy:LeasePreferenceBudgetPolicy):NonNullable<LeasePreferenceRouteOptions['budget']>{
  const consume=common(db,policy);
  if(!cap(policy.preferenceReadPerActorPerMinute,policy.perActorPerMinute)||
    !cap(policy.preferenceWritePerActorPerMinute,policy.perActorPerMinute))
    throw Error('Lease preference budget policy unavailable');
  const read=policy.preferenceReadPerActorPerMinute,write=policy.preferenceWritePerActorPerMinute;
  return {async consume(actorId,operation){
    if(operation!=='lease-preference-read'&&operation!=='lease-preference-write')return false;
    return consume(actorId,{operation,limit:operation==='lease-preference-read'?read:write});
  }};
}
