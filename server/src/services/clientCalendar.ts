import type { Db } from '../db/index.ts';
import { bad, forbidden, type AuthUser } from '../http/router.ts';
import { fleetMaintenanceCalendar } from './fleetMaintenanceCalendar.ts';

const DAY = 86400_000;
function dayValue(value: string | null): number {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw bad('bad_calendar_range', 'Укажите даты ГГГГ-ММ-ДД');
  const instant = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(instant) || new Date(instant).toISOString().slice(0, 10) !== value || value < '1900-01-01' || value > '9999-12-30')
    throw bad('bad_calendar_range', 'Укажите существующую дату');
  return instant;
}

function calendarRange(from:string|null,to:string|null){
  const first = dayValue(from), last = dayValue(to);
  if (last < first || last - first >= 62 * DAY) throw bad('bad_calendar_range', 'Выберите период до 62 дней');
}

/** Read-only customer calendar. No booking or availability is created here.
 * Days are Moscow civil dates; the last requested day is inclusive.
 * Use the same live fleet linkage as the existing customer booking/order lists.
 */
export async function clientCalendar(db: Db, user: AuthUser, from: string | null, to: string | null) {
  if (!user.roles.some(role => role === 'client' || role === 'driver')) throw forbidden();
  calendarRange(from,to);
  // One statement/snapshot: a revoked driver assignment cannot authorize a subsequent read.
  // No addresses, personal contacts, private notes, prices or performer profiles are returned.
  const items = await db.query(`
    with actor as (
      select id, roles, owner_id from users
      where id=$1 and status='active' and deleted_at is null
        and roles && '{client,driver}'::text[]
    )
    select * from (
      select 'service' as kind, b.id, b.number, b.status, b.need as service,
        b.vehicle_id, b.vehicle->>'brand' as brand, b.vehicle->>'model' as model,
        to_char(b.when_day, 'YYYY-MM-DD') as day, b.when_time as requested_time,
        -- Cancellation preserves accept_time; undo clears it. Never fall back to when_time.
        case when b.status in ('expected','arrived','diagnostics','in_work','waiting_part','agreeing','ready','invoiced','disputed','closed','cancelled')
          then b.accept_time else null end as confirmed_time,
        null::timestamptz as starts_at, null::timestamptz as ends_at,
        case when b.status='cancelled' then b.cancelled_at else null end as cancelled_at,
        case when b.status='expected' then 'confirmed'
             when b.status in ('arrived','diagnostics','in_work','waiting_part','agreeing') then 'in_progress'
             when b.status='ready' then 'ready'
             when b.status='invoiced' then 'invoiced'
             when b.status='disputed' then 'disputed'
             when b.status='closed' then 'completed'
             when b.status in ('cancelled','declined') then b.status
             else 'pending' end as confirmation,
        null::uuid as order_id, null::text as order_status,
        null::timestamptz as work_starts_at, null::timestamptz as work_ends_at
      from service_bookings b cross join actor a
      where b.when_day between $2::date and $3::date
        and b.status in ('new','clarify','expected','arrived','diagnostics','in_work','waiting_part','agreeing','ready','invoiced','disputed','closed','cancelled','declined')
        and (b.client_id=a.id or (b.created_by=a.id and 'driver'=any(a.roles) and a.owner_id=b.client_id
          and exists (select 1 from users owner where owner.id=a.owner_id and owner.status='active' and owner.deleted_at is null)
          and exists (select 1 from vehicles v where v.owner_id=a.owner_id and v.driver_id=a.id and v.id=b.vehicle_id)))
      union all
      select 'roadside' as kind, r.id, o.number, r.status, o.service,
        o.vehicle_id, o.brand, o.model,
        to_char(greatest((coalesce(s.work_starts_at,r.starts_at) at time zone 'Europe/Moscow')::date,$2::date), 'YYYY-MM-DD') as day,
        null::text as requested_time, null::text as confirmed_time,
        coalesce(s.work_starts_at,r.starts_at) as starts_at, coalesce(s.work_ends_at,r.ends_at) as ends_at, null::timestamptz as cancelled_at,
        case when r.status='confirmed' then 'confirmed' when r.status in ('cancelled','completed') then r.status else 'pending' end,
        o.id as order_id, o.status as order_status, s.work_starts_at, s.work_ends_at
      from performer_time_reservations r join orders o on o.id=r.order_id and o.client_id=r.client_id
      left join planned_order_schedules s on s.order_id=o.id and s.reservation_id=r.id
      cross join actor a
      where coalesce(s.work_starts_at,r.starts_at) < (($3::date + 1)::timestamp at time zone 'Europe/Moscow')
        and coalesce(s.work_ends_at,r.ends_at) > ($2::date::timestamp at time zone 'Europe/Moscow')
        and (o.client_id=a.id or (o.created_by=a.id and 'driver'=any(a.roles) and a.owner_id=o.client_id
          and exists (select 1 from users owner where owner.id=a.owner_id and owner.status='active' and owner.deleted_at is null)
          and exists (select 1 from vehicles v where v.owner_id=a.owner_id and v.driver_id=a.id and v.id=o.vehicle_id)))
        -- Do not call a cancelled or otherwise terminal order a live appointment.
        and (r.status in ('cancelled','completed') or o.status not in ('cancelled','completed','no_performer'))
    ) calendar
    order by day, coalesce(confirmed_time, requested_time, ''), starts_at nulls first, kind, id
    limit 501`, [user.id, from, to]);
  const maintenanceDates = await fleetMaintenanceCalendar(db, user.id, from!, to!);
  const projected=items.slice(0,500).map(({cancelled_at,work_starts_at,work_ends_at,...item})=>
    item.kind==='service'?{...item,cancelled_at}:work_starts_at&&work_ends_at?{...item,work_starts_at,work_ends_at}:item);
  return { timezone: 'Europe/Moscow', from, to, items: projected, truncated: items.length > 500, maintenanceDates };
}


/** Only real, linked appointments that the performer can already open.
 * Unlinked drafts are intentionally not published as actual bookings.
 * A revoked invitation or reassigned order cannot expose customer data.
 */
export async function performerCalendar(db:Db,user:AuthUser,from:string|null,to:string|null){
  if(!user.roles.some(role=>role==='master'||role==='tow'))throw forbidden();
  calendarRange(from,to);
  const items=await db.query(`
    select 'roadside' as kind,r.id,o.number,r.status,o.service,
      o.vehicle_id,o.brand,o.model,
      to_char(greatest((r.starts_at at time zone 'Europe/Moscow')::date,$2::date),'YYYY-MM-DD') as day,
      null::text as requested_time,null::text as confirmed_time,
      r.starts_at,r.ends_at,
      case when r.status='confirmed' then 'confirmed'
        when r.status in ('cancelled','completed') then r.status else 'pending' end as confirmation,
      o.id as order_id,o.status as order_status,s.work_starts_at,s.work_ends_at
    from performer_time_reservations r
    join orders o on o.id=r.order_id and o.client_id=r.client_id
    left join planned_order_schedules s on s.order_id=o.id and s.reservation_id=r.id
    join users u on u.id=r.performer_id and u.status='active' and u.deleted_at is null
    join performer_profiles p on p.user_id=u.id and p.kind in ('master','tow')
    where r.performer_id=$1
      and ((p.kind='master' and 'master'=any(u.roles)) or (p.kind='tow' and 'tow'=any(u.roles)))
      and r.starts_at < (($3::date + 1)::timestamp at time zone 'Europe/Moscow')
      and r.ends_at > ($2::date::timestamp at time zone 'Europe/Moscow')
      and (o.performer_id=$1 or (o.performer_id is null and o.status='searching' and exists (
        select 1 from order_dispatch d where d.order_id=o.id and d.performer_id=$1
          and d.status in ('ringing','bidding')
      )))
      and (r.status in ('cancelled','completed') or o.status not in ('cancelled','completed','no_performer'))
    order by r.starts_at,r.id limit 501`,[user.id,from,to]);
  const projected=items.slice(0,500).map(({work_starts_at,work_ends_at,...item})=>
    work_starts_at&&work_ends_at?{...item,work_starts_at,work_ends_at}:item);
  return {timezone:'Europe/Moscow',from,to,items:projected,truncated:items.length>500};
}
