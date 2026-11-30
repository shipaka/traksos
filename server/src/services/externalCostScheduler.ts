import type {Db} from '../db/index.ts';
import {config} from '../config.ts';
import type {AuthUser} from '../http/router.ts';
import {scanExternalCostAlertInTransaction} from './externalCostAlertCases.ts';

type Schedule={scopeId:string;actorId:string;endDay:string;windowDays:number;cadenceDays:number;
  accountingKey:string;serviceKey:string;currency:string};
type TickItem={scopeId:string;outcome:'skipped'|'unknown'|'no_signal'|'created'|'updated'|'unchanged'|'failed'};
const retryMinutes=15;
function shift(day:string,offset:number){
  const value=new Date(day+'T00:00:00Z');
  value.setUTCDate(value.getUTCDate()+offset);
  return value.toISOString().slice(0,10);
}

/** One bounded internal tick. No timer installed; deployment must wire it into
 * the existing worker after approving calendar, cadence, actor and grants.
 * Each scan and cursor advancement share one transaction. Competing workers
 * skip a stale candidate after row-lock recheck. Unknown data never advances.
 */
export async function tickExternalCostSchedules(db:Db,now=()=>new Date(),limit=10){
  if(config.sandboxInstance)return {items:[] as TickItem[]};
  if(!Number.isSafeInteger(limit)||limit<1||limit>20)throw new Error('Invalid expense schedule limit');
  const clock=now();
  const today=clock.toISOString().slice(0,10);
  const retryAt=new Date(clock.getTime()+retryMinutes*60000).toISOString();
  const due=await db.query<{scopeId:string;endDay:string}>(`select x.scope_id as "scopeId",to_char(x.next_end_day,'YYYY-MM-DD') as "endDay"
    from external_expense_scan_schedules x join external_expense_scopes s on s.id=x.scope_id and s.enabled
    where x.enabled and x.next_end_day<=$1::date and x.retry_after<=$2::timestamptz
    order by x.retry_after,x.next_end_day,x.scope_id limit $3`,[today,clock.toISOString(),limit]);
  const items:TickItem[]=[];
  for(const candidate of due){
    try{
      const item=await db.tx(async q=>{
        const row=await q.one<Schedule>(`select x.scope_id as "scopeId",x.actor_id as "actorId",
          to_char(x.next_end_day,'YYYY-MM-DD') as "endDay",x.window_days as "windowDays",x.cadence_days as "cadenceDays",
          s.accounting_key as "accountingKey",s.service_key as "serviceKey",s.currency
          from external_expense_scan_schedules x join external_expense_scopes s on s.id=x.scope_id and s.enabled
          where x.scope_id=$1 and x.enabled and x.next_end_day=$2::date and x.retry_after<=$3::timestamptz
          for update of x`,[candidate.scopeId,candidate.endDay,clock.toISOString()]);
        if(!row)return {scopeId:candidate.scopeId,outcome:'skipped' as const};
        const actor=await q.one<AuthUser>(`select id,phone,name,roles,status,owner_id from users
          where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null`,[row.actorId]);
        if(!actor)throw new Error('Scheduled expense actor unavailable');
        const result=await scanExternalCostAlertInTransaction(q,actor,{
          accountingKey:row.accountingKey,serviceKey:row.serviceKey,currency:row.currency,
          baselineStartDay:shift(row.endDay,-2*row.windowDays),baselineEndDay:shift(row.endDay,-row.windowDays),
          currentStartDay:shift(row.endDay,-row.windowDays),currentEndDay:row.endDay,
        },()=>clock);
        if(result.status==='unknown'){
          await q.query(`update external_expense_scan_schedules set retry_after=$2::timestamptz,last_attempt_at=$3::timestamptz,last_outcome='unknown'
            where scope_id=$1`,[row.scopeId,retryAt,clock.toISOString()]);
        }else{
          await q.query(`update external_expense_scan_schedules set next_end_day=$2::date,last_completed_end_day=$3::date,
            retry_after=$4::timestamptz,last_attempt_at=$4::timestamptz,last_outcome=$5 where scope_id=$1`,
            [row.scopeId,shift(row.endDay,row.cadenceDays),row.endDay,clock.toISOString(),result.status]);
        }
        return {scopeId:row.scopeId,outcome:result.status};
      });
      items.push(item);
    }catch{
      // The failed scan transaction is rolled back. Do not write raw error data,
      // and do not overwrite a cursor another worker has already advanced.
      await db.query(`update external_expense_scan_schedules set retry_after=$3::timestamptz,
        last_attempt_at=$4::timestamptz,last_outcome='failed'
        where scope_id=$1 and enabled and next_end_day=$2::date and retry_after<=$4::timestamptz`,
        [candidate.scopeId,candidate.endDay,retryAt,clock.toISOString()]);
      items.push({scopeId:candidate.scopeId,outcome:'failed'});
    }
  }
  return {items};
}
