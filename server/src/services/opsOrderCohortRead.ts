import type {Db} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {projectOrderCohort,type CohortOrder} from '../domain/opsOrderCohort.ts';
const LIMIT=10000;
export async function readOpsOrderCohort(db:Db,actor:AuthUser,from:Date,until:Date,waitMinutes:number,now:()=>Date){
  if(config.sandboxInstance||db.driver!=='pg'||actor.status!=='active'||!actor.roles.includes('admin')||config.adminPhones.length!==1)throw forbidden();
  if(!Number.isFinite(+from)||!Number.isFinite(+until)||+until<=+from||+until-+from>30*86400000||
    +until>+now()||!Number.isSafeInteger(waitMinutes)||waitMinutes<5||waitMinutes>120)throw bad('invalid_cohort_period');
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read');
    if(!await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
      and delete_requested_at is null and owner_id is null and admin_preview_until is null
      and roles=array['admin']::text[] and phone=any($2::text[]) for share`,[actor.id,config.adminPhones]))throw forbidden();
    const clock=await q.one<{asOf:Date}>('select transaction_timestamp() as "asOf"');
    if(!clock||+until>+new Date(clock.asOf))throw bad('invalid_cohort_period');
    const rows=await q.query<CohortOrder>(`
      with cohort as (
        select o.id,o.service,o.location_region,o.zone_id,o.night,o.status,o.created_at,o.dispatch_started_at
        from orders o join users payer on payer.id=o.client_id join users author on author.id=o.created_by
        where o.created_at >= $1 and o.created_at < $2
          and payer.admin_preview_until is null and author.admin_preview_until is null
        order by o.created_at,o.id limit $4
      )
      select c.id::text as id,c.service,c.location_region as region,c.zone_id as zone,c.night,c.status,
        extract(hour from c.created_at at time zone 'Europe/Moscow')::int as hour,
        a.id is not null as "hadAbsence",
        (a.id is not null and exists(select 1 from order_events e where e.order_id=c.id
          and e.type='accepted' and e.actor_id is not null and e.id>a.id)) as "acceptedAfterAbsence",
        case when c.status='no_performer' and a.actor_id is null and a.id is not null
          and a.id>coalesce((select max(r.id) from order_events r where r.order_id=c.id and r.type in ('retry','performer_dropped')),0)
          then a.data->>'absenceReason' else null end as "currentReason",
        c.dispatch_started_at is not null as "dispatchStarted",
        (c.status='searching' and c.dispatch_started_at is not null and
          c.dispatch_started_at<=transaction_timestamp()-$3::int*interval '1 minute') as "currentlyWaiting"
      from cohort c left join lateral (select id,actor_id,data from order_events where order_id=c.id
        and type='no_performer' order by id desc limit 1) a on true
    `,[from,until,waitMinutes,LIMIT+1]);
    return {...projectOrderCohort(rows.slice(0,LIMIT),rows.length>LIMIT),from:from.toISOString(),until:until.toISOString(),
      asOf:new Date(clock.asOf).toISOString(),timezone:'Europe/Moscow' as const,waitMinutes};
  });
}
