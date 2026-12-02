import type {Db} from '../db/index.ts';

export type LeaseReminderQueueHealth={
  businessDay:string;total:number;pending:number;running:number;done:number;exhausted:number;
  ready:number;expired:number;
};
const fields=['total','pending','running','done','exhausted','ready','expired'] as const;
type Row={business_day:unknown}&Record<typeof fields[number],unknown>;
function day(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000'))return false;
  const t=Date.parse(v+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
}
function count(v:unknown):number|null{
  if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(v))return null;
  const n=Number(v);return Number.isSafeInteger(n)&&n>=0?n:null;
}
function decode(r:Row|undefined):LeaseReminderQueueHealth|null{
  if(!r||!day(r.business_day))return null;
  const total=count(r.total),pending=count(r.pending),running=count(r.running),done=count(r.done),
    exhausted=count(r.exhausted),ready=count(r.ready),expired=count(r.expired);
  if(total===null||pending===null||running===null||done===null||exhausted===null||ready===null||expired===null||
    pending+running+done+exhausted!==total||ready>pending||expired>running)return null;
  return {businessDay:r.business_day,total,pending,running,done,exhausted,ready,expired};
}
/** Trusted operational read only. The caller must independently authorize
 * the administrator/operator and supply a live monitoring gate. No endpoint,
 * recipient/contract identifiers, raw errors, tokens, or arbitrary filters.
 * Failure/denial returns null, never an invented healthy zero. */
export async function readFleetLeaseReminderQueueHealth(db:Db,allowMonitor:()=>boolean):Promise<LeaseReminderQueueHealth|null>{
  if(db.driver!=='pg'||typeof allowMonitor!=='function')return null;
  try{
    if(allowMonitor()!==true)return null;
    const value=await db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      if(allowMonitor()!==true)return null;
      const rows=await q.query<Row>(`with sample as materialized (select clock_timestamp() as at),
        t as (select at,(at at time zone 'Europe/Moscow')::date as d from sample)
        select t.d::text as business_day, x.* from t cross join lateral (
          select count(*)::text as total,
            count(*) filter(where state='pending')::text as pending,
            count(*) filter(where state='running')::text as running,
            count(*) filter(where state='done')::text as done,
            count(*) filter(where state='exhausted')::text as exhausted,
            count(*) filter(where state='pending' and available_at<=t.at)::text as ready,
            count(*) filter(where state='running' and lease_until<=t.at)::text as expired
          from fleet_lease_reminder_queue where business_day=t.d
        ) x`);
      if(allowMonitor()!==true||!Array.isArray(rows)||rows.length!==1)return null;
      return decode(rows[0]);
    });
    return allowMonitor()===true?value:null;
  }catch{return null;}
}
