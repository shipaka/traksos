import type { Queryable } from '../db/index.ts';
import type { ManualDateKind } from './fleetMaintenanceDates.ts';

export type MaintenanceCalendarDate = {
  id: string; vehicle_id: string; kind: ManualDateKind; day: string;
  brand: string | null; model: string | null; source: 'owner_confirmed';
};

/** Caller validates calendar range and takes actorId from the authenticated
 * session. The latest revision is selected BEFORE filtering its date;
 * moving or clearing a date must never resurrect an older reminder.
 * This is a due date, not a booking, completion or statutory deadline.
 */
export async function fleetMaintenanceCalendar(db: Queryable, actorId: string, from: string, to: string) {
  const rows = await db.query<MaintenanceCalendarDate>(`
    with latest as (
      select distinct on (r.vehicle_id,r.kind)
        r.id, r.vehicle_id, r.kind, r.due_on, r.source, v.brand, v.model
      from fleet_maintenance_date_revisions r
      join vehicles v on v.id=r.vehicle_id and v.owner_id=r.owner_id
      join users u on u.id=r.owner_id
      where r.owner_id=$1 and r.invalidated_at is null and u.status='active' and u.deleted_at is null
        and u.delete_requested_at is null and u.admin_preview_until is null
        and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles))
      order by r.vehicle_id,r.kind,r.id desc
    )
    select id::text,vehicle_id,kind,due_on::text as day,brand,model,source
    from latest where due_on between $2::date and $3::date
    order by due_on,vehicle_id,kind limit 501`, [actorId,from,to]);
  return { items: rows.slice(0,500), truncated: rows.length>500 };
}
