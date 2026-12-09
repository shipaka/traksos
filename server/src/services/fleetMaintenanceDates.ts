import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound } from '../http/router.ts';
import { classifyFleetDueDate } from '../domain/fleetDueDate.ts';

export type ManualDateKind = 'maintenance' | 'inspection';
type DateRevision = {
  id: string; kind: ManualDateKind; dueOn: string | null;
  source: 'owner_confirmed'; recordedAt: Date | string;
};
const columns = 'id::text, kind, due_on::text as "dueOn", source, recorded_at as "recordedAt"';

// The actor is derived from the authenticated session. No caller-supplied
// owner override or new mechanic/driver permission is introduced here.
async function lockOwnedVehicle(q: Queryable, actorId: string, vehicleId: string) {
  const vehicle = await q.one('select id from vehicles where id=$1 and owner_id=$2 for update', [vehicleId, actorId]);
  if (!vehicle) throw notFound('Машина не найдена');
  const actor = await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
    and delete_requested_at is null and admin_preview_until is null
    and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles)) for share`, [actorId]);
  if (!actor) throw forbidden('Сроки обслуживания подтверждает владелец автопарка');
}

export class FleetMaintenanceDates {
  constructor(private readonly db: Db) {}

  async current(actorId: string, vehicleId: string) {
    return this.db.tx(async q => {
      await lockOwnedVehicle(q, actorId, vehicleId);
      return q.query<DateRevision>(`select distinct on (kind) ${columns}
        from fleet_maintenance_date_revisions where owner_id=$1 and vehicle_id=$2 and invalidated_at is null
        order by kind,id desc`, [actorId, vehicleId]);
    });
  }

  async record(actorId: string, vehicleId: string, kind: ManualDateKind, dueOn: string | null, expectedRevisionId?: string | null) {
    if (kind !== 'maintenance' && kind !== 'inspection')
      throw bad('bad_maintenance_kind','Укажите ТО или техосмотр');
    if (dueOn !== null && (dueOn<'1900-01-01'||dueOn>'9999-12-24'||classifyFleetDueDate({dueDate:dueOn, today:dueOn, source:'owner_confirmed', leadDays:0}).status !== 'due_today'))
      throw bad('bad_maintenance_date','Укажите существующую дату от 01.01.1900 до 24.12.9999 или оставьте её неизвестной');
    return this.db.tx(async q => {
      // Serialize date changes with current vehicle ownership and live actor.
      await lockOwnedVehicle(q, actorId, vehicleId);
      const previous = await q.one<DateRevision>(`select ${columns} from fleet_maintenance_date_revisions
        where owner_id=$1 and vehicle_id=$2 and kind=$3 and invalidated_at is null order by id desc limit 1`, [actorId,vehicleId,kind]);
      if (expectedRevisionId !== undefined && (previous?.id ?? null) !== expectedRevisionId)
        throw conflict('stale_maintenance_revision','Дата уже изменена. Обновите карточку машины.');
      if (previous && previous.dueOn === dueOn) return previous;
      const revision = await q.one<DateRevision>(`insert into fleet_maintenance_date_revisions
        (owner_id,vehicle_id,kind,due_on) values ($1,$2,$3,$4::date) returning ${columns}`, [actorId,vehicleId,kind,dueOn]);
      if (!revision) throw new Error('Maintenance date revision not returned');
      return revision;
    });
  }
}
