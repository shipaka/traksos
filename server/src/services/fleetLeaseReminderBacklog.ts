import type {Db} from '../db/index.ts';

export type LeaseBacklogCount={count:number;truncated:boolean};
export type LeaseReminderBacklog={
  businessDay:string;
  pastPending:LeaseBacklogCount;
  pastRunning:LeaseBacklogCount;
  futureJobs:LeaseBacklogCount;
};
type Policy={enabled?:boolean;sampleLimit:number;allowObservation:()=>boolean};
const integer=(v:unknown,min:number,max:number):v is number=>
  typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
function day(v:unknown):v is string{
  if(typeof v!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)||v.startsWith('0000'))return false;
  const ms=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
function decode(v:unknown,limit:number):LeaseBacklogCount|null{
  if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,4})$/.test(v))return null;
  const n=Number(v);
  return integer(n,0,limit+1)?{count:Math.min(n,limit),truncated:n>limit}:null;
}
type Row={business_day:unknown;past_pending:unknown;past_running:unknown;future_jobs:unknown};
const sql=`with sample as materialized (
  select (transaction_timestamp() at time zone 'Europe/Moscow')::date as d
)
select s.d::text as business_day,
  (select count(*)::text from (
    select 1 from fleet_lease_reminder_queue q
    where q.business_day<s.d and q.state='pending'
    order by q.business_day,q.available_at,q.grant_revision limit $1::integer
  ) p) as past_pending,
  (select count(*)::text from (
    select 1 from fleet_lease_reminder_queue q
    where q.business_day<s.d and q.state='running'
    order by q.business_day,q.lease_until,q.grant_revision limit $1::integer
  ) r) as past_running,
  (select count(*)::text from (
    select 1 from fleet_lease_reminder_queue q
    where q.business_day>s.d
    order by q.business_day,q.grant_revision limit $1::integer
  ) f) as future_jobs
from sample s`;
/** Internal aggregate-only observation. Old unfinished jobs are not replayable
 * by AC. Future rows are a signal for clock investigation, not proof of cause.
 * Count is exact only when truncated=false; never expose row identifiers.
 */
export function createFleetLeaseReminderBacklog(db:Db,policy?:Policy){
  if(policy?.enabled!==true)return null;
  if(db.driver!=='pg'||!integer(policy.sampleLimit,1,10000)||
    typeof policy.allowObservation!=='function')throw Error('lease reminder backlog policy');
  const limit=policy.sampleLimit,allow=policy.allowObservation;
  function gate(){try{return allow()===true;}catch{return false;}}
  let busy=false;
  async function read():Promise<LeaseReminderBacklog|null>{
    if(busy||!gate())return null;
    busy=true;
    try{
      const result=await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read read only');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '500ms'");
        if(!gate())return null;
        const rows=await q.query<Row>(sql,[limit+1]);
        if(!gate()||!Array.isArray(rows)||rows.length!==1)return null;
        const r=rows[0];
        if(!r||!day(r.business_day))return null;
        const pastPending=decode(r.past_pending,limit),pastRunning=decode(r.past_running,limit),
          futureJobs=decode(r.future_jobs,limit);
        if(!pastPending||!pastRunning||!futureJobs)return null;
        return {businessDay:r.business_day,pastPending,pastRunning,futureJobs};
      });
      return gate()?result:null;
    }catch{return null;}
    finally{busy=false;}
  }
  return {read};
}
