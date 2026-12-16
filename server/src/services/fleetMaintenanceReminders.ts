import type { Db } from '../db/index.ts';
import { bad, conflict, forbidden } from '../http/router.ts';

const activeOwner = "status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles))";
const moscowToday = "(now() at time zone 'Europe/Moscow')::date";

/** Owner identity comes from the authenticated session, never request data.
 * No stored preferences = disabled; [] explicitly disables future notices.
 */
function normalizeDays(days:unknown):number[] {
  if (!Array.isArray(days) || days.length>12 ||
      days.some(n=>!Number.isInteger(n)||n<0||n>366))
    throw bad('bad_reminder_days','Выберите до 12 сроков от 0 до 366 дней');
  return [...new Set<number>(days)].sort((a,b)=>b-a);
}

export async function setFleetReminderDays(db:Db, actorId:string, days:unknown, expectedDays?:unknown) {
  const leadDays=normalizeDays(days);
  const expected=expectedDays===undefined?undefined:normalizeDays(expectedDays);
  return db.tx(async q=>{
    const actor=await q.one(`select id from users where id=$1 and ${activeOwner} for update`,[actorId]);
    if(!actor)throw forbidden('Напоминания настраивает владелец автопарка');
    // Compare the last read values while holding the same owner lock as every
    // preference writer. Legacy clients omit the optional precondition.
    if(expected!==undefined){
      const current=await q.one<{lead_days:number[]}>(`select lead_days from fleet_maintenance_reminder_preferences where owner_id=$1`,[actorId]);
      const currentDays=normalizeDays(current?.lead_days??[]);
      if(JSON.stringify(currentDays)!==JSON.stringify(expected))
        throw conflict('stale_maintenance_reminder_days','Интервалы изменились. Обновите настройки напоминаний.');
      if(JSON.stringify(currentDays)===JSON.stringify(leadDays))return currentDays;
    }
    await q.query(`insert into fleet_maintenance_reminder_preferences(owner_id,lead_days) values($1,$2::int[])
      on conflict(owner_id) do update set lead_days=excluded.lead_days,updated_at=now()`,[actorId,leadDays]);
    return leadDays;
  });
}

export async function getFleetReminderDays(db:Db,actorId:string):Promise<number[]> {
  const row=await db.one<{lead_days:number[]}>(`select coalesce(p.lead_days,'{}'::int[]) as lead_days
    from users u left join fleet_maintenance_reminder_preferences p on p.owner_id=u.id
    where u.id=$1 and u.status='active' and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null and u.owner_id is null
      and 'client'=any(u.roles) and not ('driver'=any(u.roles))`,[actorId]);
  if(!row)throw forbidden('Напоминания доступны владельцу автопарка');
  return row.lead_days;
}

type Candidate={revisionId:string;vehicleId:string;kind:'maintenance'|'inspection';dueOn:string;leadDays:number};

/** Internal bounded inbox batch, not a scheduled job or push delivery.
 * Exact-day policy only: missed days are not silently replayed.
 * Per-vehicle lock matches the revision writer; owner lock serializes opt-out.
 */
export async function storeFleetReminderBatch(db:Db,ownerId:string,limit=100) {
  if(!Number.isInteger(limit)||limit<1||limit>100)throw bad('bad_reminder_limit','Размер пакета от 1 до 100');
  const candidates=await db.query<Candidate>(`
    with latest as (
      select distinct on (r.vehicle_id,r.kind) r.id,r.vehicle_id,r.kind,r.due_on
      from fleet_maintenance_date_revisions r
      join vehicles v on v.id=r.vehicle_id and v.owner_id=r.owner_id
      where r.owner_id=$1 and r.invalidated_at is null order by r.vehicle_id,r.kind,r.id desc
    )
    select r.id::text as "revisionId",r.vehicle_id as "vehicleId",r.kind,
      r.due_on::text as "dueOn",d.days as "leadDays"
    from latest r join fleet_maintenance_reminder_preferences p on p.owner_id=$1
    join users u on u.id=p.owner_id and u.status='active' and u.deleted_at is null
      and u.delete_requested_at is null and u.admin_preview_until is null
      and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles))
    cross join lateral unnest(p.lead_days) as d(days)
    where r.due_on=${moscowToday}+d.days
      and not exists(select 1 from fleet_maintenance_reminder_marks m where m.revision_id=r.id and m.lead_days=d.days)
    order by r.id,d.days limit $2`,[ownerId,limit+1]);
  let stored=0;
  for(const c of candidates.slice(0,limit)){
    const inserted=await db.tx(async q=>{
      const vehicle=await q.one('select id from vehicles where id=$1 and owner_id=$2 for update',[c.vehicleId,ownerId]);
      if(!vehicle)return false;
      const actor=await q.one(`select id from users where id=$1 and ${activeOwner} for share`,[ownerId]);
      if(!actor)return false;
      const current=await q.one(`select r.id from fleet_maintenance_date_revisions r
        join fleet_maintenance_reminder_preferences p on p.owner_id=r.owner_id
        where r.owner_id=$1 and r.vehicle_id=$2 and r.kind=$3 and r.invalidated_at is null
          and r.id=(select max(id) from fleet_maintenance_date_revisions
            where owner_id=$1 and vehicle_id=$2 and kind=$3 and invalidated_at is null)
          and r.id=$4::bigint and r.due_on=${moscowToday}+$5::int
          and $5::int=any(p.lead_days)`,[ownerId,c.vehicleId,c.kind,c.revisionId,c.leadDays]);
      if(!current)return false;
      const marker=await q.one(`insert into fleet_maintenance_reminder_marks(revision_id,lead_days)
        values($1,$2) on conflict do nothing returning revision_id`,[c.revisionId,c.leadDays]);
      if(!marker)return false;
      const title=c.kind==='maintenance'?'Срок ТО':'Срок техосмотра';
      const body=c.leadDays===0?'Сегодня наступает указанный вами срок: '+c.dueOn+'.'
        :'Указанный вами срок '+c.dueOn+' (осталось дней: '+c.leadDays+').';
      await q.query('insert into notifications(user_id,kind,title,body,data) values($1,$2,$3,$4,$5)',
        [ownerId,'fleet_maintenance_due',title,body,{vehicleId:c.vehicleId,revisionId:c.revisionId,kind:c.kind,dueOn:c.dueOn,leadDays:c.leadDays}]);
      return true;
    });
    if(inserted)stored++;
  }
  return {examined:Math.min(candidates.length,limit),stored,truncated:candidates.length>limit};
}
