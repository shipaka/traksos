import type {Db,Queryable} from '../db/index.ts';
import {HttpError,forbidden,type AuthUser} from '../http/router.ts';
import type {OdometerOperation} from '../http/fleetOdometerRoutes.ts';

type Limit={actor:number;global:number};
export type OdometerBudgetPolicy=Readonly<Record<OdometerOperation,Readonly<Limit>>>;
// Provisional 60s windows, not an approved production policy. Photo writes
// and reads have different cost profiles. Every attempt consumes a reservation.
export const STAGED_ODOMETER_BUDGET:OdometerBudgetPolicy=Object.freeze({
  capability:Object.freeze({actor:60,global:600}),
  submit:Object.freeze({actor:6,global:40}),
  list:Object.freeze({actor:30,global:300}),
  review:Object.freeze({actor:20,global:200}),
  photo:Object.freeze({actor:20,global:150}),
});
const ops=['capability','submit','list','review','photo'] as const;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const limited=()=>new HttpError(429,'odometer_rate_limit','Слишком много запросов. Повторите позже.');
async function reserve(q:Queryable,scope:'global'|'actor',id:string,op:OdometerOperation,max:number,window:string){
  const row=await q.one<{used:number}>(`insert into fleet_odometer_request_budget(scope,identity,operation,window_start,used)
    values($1,$2,$3,$4::timestamptz,1)
    on conflict(scope,identity,operation) do update set
      window_start=case when fleet_odometer_request_budget.window_start<excluded.window_start
        then excluded.window_start else fleet_odometer_request_budget.window_start end,
      used=case when fleet_odometer_request_budget.window_start<excluded.window_start
        then 1 else fleet_odometer_request_budget.used+1 end
    where fleet_odometer_request_budget.window_start<excluded.window_start
      or (fleet_odometer_request_budget.window_start=excluded.window_start
          and fleet_odometer_request_budget.used<$5)
    returning used`,[scope,id,op,window,max]);
  if(!row)throw limited();
}
export function createFleetOdometerBudget(db:Db,policy:OdometerBudgetPolicy){
  if(db.driver!=='pg')throw Error('odometer_budget_requires_pg');
  const limits=Object.fromEntries(ops.map(op=>{
    const v=policy[op];if(!v||!Number.isSafeInteger(v.actor)||!Number.isSafeInteger(v.global)||
      v.actor<1||v.global<v.actor||v.global>100000)throw Error('invalid_odometer_budget_policy');
    return [op,{actor:v.actor,global:v.global}];
  })) as Record<OdometerOperation,Limit>;
  return async(actor:AuthUser,operation:OdometerOperation)=>{
    if(!uuid.test(actor.id)||actor.status!=='active'||!ops.includes(operation))throw forbidden();
    const limit=limits[operation];
    await db.tx(async q=>{
      // Single DB clock value. Global row always locked first. If actor
      // quota fails, rollback both increments. Requests reaching the service
      // consume quota even when its validation fails.
      const window=await q.one<{bucket:string}>(`select date_trunc('minute',clock_timestamp())::text as bucket`);
      if(!window?.bucket)throw Error('odometer_budget_clock');
      await reserve(q,'global','global',operation,limit.global,window.bucket);
      await reserve(q,'actor',actor.id,operation,limit.actor,window.bucket);
    });
  };
}
// Host scheduler may invoke this bounded cleanup. No automatic task and no
// deletion of a live window. Excludes global rows; old identities expire.
export async function pruneFleetOdometerBudget(db:Db,limit=500){
  if(db.driver!=='pg'||!Number.isSafeInteger(limit)||limit<1||limit>1000)throw Error('invalid_budget_cleanup');
  const rows=await db.query<{identity:string}>(`with expired as (
    select scope,identity,operation from fleet_odometer_request_budget
    where scope='actor' and window_start<clock_timestamp()-interval '2 days'
    order by window_start,identity,operation limit $1 for update skip locked
    ) delete from fleet_odometer_request_budget b using expired e
    where b.scope=e.scope and b.identity=e.identity and b.operation=e.operation returning b.identity`,[limit]);
  return rows.length;
}
