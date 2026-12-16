import type { Db, Queryable } from '../db/index.ts';
import { TRAKBOT_AI_LIMIT_24H } from '../domain/trakbotAiRouting.ts';

const standard={daily:TRAKBOT_AI_LIMIT_24H, monthly:30};
const repeat={daily:10, monthly:120};
const platform={daily:100, monthly:1500};
export type TrakBotAiQuota={today:number;dayLimit:number;month:number;monthLimit:number;available:boolean};

type Usage={personal_day:number;personal_month:number;platform_day:number;platform_month:number;repeat_customer:boolean};
export async function readTrakBotAiQuota(db:Queryable,userId:string,customer:boolean,at?:string):Promise<TrakBotAiQuota|null>{
  const row=await db.one<Usage>(`
    with boundary as (
      select date_trunc('day',coalesce($3::timestamptz,now()) at time zone 'Europe/Moscow') at time zone 'Europe/Moscow' as day_start,
             date_trunc('month',coalesce($3::timestamptz,now()) at time zone 'Europe/Moscow') at time zone 'Europe/Moscow' as month_start
    ), usage as (
      select count(*) filter (where a.user_id=$1 and a.ai_reserved_at>=b.day_start)::int personal_day,
             count(*) filter (where a.user_id=$1)::int personal_month
      from boundary b join trakbot_request_attempts a on a.user_id=$1 and a.ai_reserved_at >= b.month_start
    )
    select usage.personal_day,usage.personal_month,
           coalesce((select used from trakbot_ai_quota_days where msk_day=(coalesce($3::timestamptz,now()) at time zone 'Europe/Moscow')::date),0)::int platform_day,
           coalesce((select sum(used) from trakbot_ai_quota_days where msk_day>=date_trunc('month',coalesce($3::timestamptz,now()) at time zone 'Europe/Moscow')::date
                     and msk_day<=(coalesce($3::timestamptz,now()) at time zone 'Europe/Moscow')::date),0)::int platform_month,
           ($2::boolean and (select count(*)=2 from (
      select o.id from orders o
      where o.client_id=$1 and o.status='completed' and o.performer_id is not null
        and o.completed_at >= now()-interval '90 days' and o.completed_at <= now()
        and exists (
          select 1 from payments p where p.order_id=o.id and p.kind in ('work','consult')
            and p.method='invoice' and p.provider='invoice' and p.status='captured'
            and p.amount>0 and p.total>0 and p.refunded_amount=0
            and exists(select 1 from ledger_entries le where le.payment_id=p.id and le.order_id=o.id
                       and le.account='client' and le.kind='payment' and le.amount=-p.total)
            and exists(select 1 from audit_log al where al.target=p.id::text and al.action='invoice.paid')
        )
        and not exists(select 1 from payments p where p.order_id=o.id and
             (p.refunded_amount>0 or p.status in ('refunded','partially_refunded')
              or exists(select 1 from payment_refund_requests pr where pr.payment_id=p.id and pr.status<>'failed')))
      limit 2
    ) qualifying)) repeat_customer from usage`,[userId,customer,at??null]);
  if(!row)return null;
  const counts=[row.personal_day,row.personal_month,row.platform_day,row.platform_month];
  if(counts.some(n=>!Number.isSafeInteger(n)||n<0))return null;
  const limit=row.repeat_customer===true?repeat:standard;
  return {today:row.personal_day,dayLimit:limit.daily,month:row.personal_month,monthLimit:limit.monthly,
    available:row.personal_day<limit.daily && row.personal_month<limit.monthly &&
      row.platform_day<platform.daily && row.platform_month<platform.monthly};
}

export function reserveTrakBotAiQuota(db:Db,userId:string,customer:boolean,attemptId:string,generation:string):Promise<boolean> {
  return db.tx(async q=>{
    // Global admission serializes reservations across accounts/processes.
    // Lock order is global→account; no other path waits for the global lock.
    // Each separate SQL command sees prior committed reservations under READ COMMITTED.
    await q.query("select pg_advisory_xact_lock(374152, 1)");
    await q.query('select pg_advisory_xact_lock(hashtext($1))',['trakbot:'+userId]);
    const stamp=await q.one<{at:string}>('select clock_timestamp()::text as at');
    if(!stamp?.at)return false;
    const quota=await readTrakBotAiQuota(q,userId,customer,stamp.at);
    if(!quota?.available)return false;
    const reservation=await q.one<{id:string}>(`
      update trakbot_request_attempts a set ai_used=true,ai_reserved_at=$4::timestamptz
      where a.id=$1::bigint and a.user_id=$2 and not a.ai_used
        and a.requested_at > clock_timestamp() - interval '1 day'
        and exists (select 1 from trakbot_history_generation g where g.user_id=$2 and g.generation=$3::bigint)
      returning a.id::text as id`,[attemptId,userId,generation,stamp.at]);
    if(!reservation)return false;
    await q.query(`insert into trakbot_ai_quota_days(msk_day,used)
      values(($1::timestamptz at time zone 'Europe/Moscow')::date,1)
      on conflict(msk_day) do update set used=trakbot_ai_quota_days.used+1`,[stamp.at]);
    return true;
  }).catch(()=>false); // Cannot verify budget: local response only.
}
