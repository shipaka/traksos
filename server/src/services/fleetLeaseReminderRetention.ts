import type {Db,Queryable} from '../db/index.ts';

export type LeaseReminderRetentionPolicy={
  enabled?:boolean;
  terminalDays:number;
  budgetMinutes:number;
  batchSize:number;
  allowMaintenance:()=>boolean;
};
export type LeaseReminderRetentionResult=
  {status:'complete';terminalRemoved:number;budgetRemoved:number}|
  {status:'disabled'|'unavailable'};

const integer=(v:unknown,min:number,max:number):v is number=>
  typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
function count(rows:unknown,limit:number):number{
  if(!Array.isArray(rows)||rows.length!==1)throw Error('retention count unavailable');
  const v=rows[0]?.removed;
  if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,3})$/.test(v)||!integer(Number(v),0,limit))
    throw Error('retention count invalid');
  return Number(v);
}
const terminalSql=`with picked as materialized (
  select business_day,grant_revision from fleet_lease_reminder_queue
  where business_day < (transaction_timestamp() at time zone 'Europe/Moscow')::date - $1::integer
    and state in ('done','exhausted') and claim_token is null and lease_until is null
  order by business_day,grant_revision limit $2::integer for update skip locked
), removed as (
  delete from fleet_lease_reminder_queue q using picked p
  where q.business_day=p.business_day and q.grant_revision=p.grant_revision
    and q.state in ('done','exhausted') and q.claim_token is null and q.lease_until is null
  returning 1
) select count(*)::text as removed from removed`;
const budgetSql=`with picked as materialized (
  select scope_key,bucket from fleet_lease_reminder_monitor_budget
  where bucket < floor(extract(epoch from transaction_timestamp())/60)::bigint - $1::bigint
  order by bucket,scope_key limit $2::integer for update skip locked
), removed as (
  delete from fleet_lease_reminder_monitor_budget b using picked p
  where b.scope_key=p.scope_key and b.bucket=p.bucket returning 1
) select count(*)::text as removed from removed`;

/** Explicitly invoked maintenance only. Never removes receipts, inbox,
 * pending or running work, grants, or contracts. Policy is host-owned.
 * A complete pass means two bounded statements committed, not an empty backlog.
 */
export function createFleetLeaseReminderRetention(db:Db,policy?:LeaseReminderRetentionPolicy){
  if(policy?.enabled!==true)return null;
  if(db.driver!=='pg'||!integer(policy.terminalDays,30,3650)||
    !integer(policy.budgetMinutes,1440,525600)||!integer(policy.batchSize,1,1000)||
    typeof policy.allowMaintenance!=='function')throw Error('lease reminder retention policy');
  const {terminalDays,budgetMinutes,batchSize,allowMaintenance}=policy;
  let busy=false;
  function allowed(){try{return allowMaintenance()===true;}catch{return false;}}
  function requireGate(){if(!allowed())throw Error('retention denied');}
  async function run():Promise<LeaseReminderRetentionResult>{
    if(!allowed())return {status:'disabled'};
    if(busy)return {status:'unavailable'};
    busy=true;
    try{
      return await db.tx(async(q:Queryable)=>{
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '500ms'");
        requireGate();
        const terminalRemoved=count(await q.query(terminalSql,[terminalDays,batchSize]),batchSize);
        requireGate();
        const budgetRemoved=count(await q.query(budgetSql,[budgetMinutes,batchSize]),batchSize);
        requireGate();
        return {status:'complete' as const,terminalRemoved,budgetRemoved};
      });
    }catch{return {status:'unavailable'};}
    finally{busy=false;}
  }
  return {run};
}
