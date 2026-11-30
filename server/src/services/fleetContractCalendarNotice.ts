import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, type AuthUser } from '../http/router.ts';
import { projectFleetContract } from '../domain/fleetContractPolicy.ts';
import type { FleetContractSource } from './fleetContractRead.ts';

const DAY = 86400000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const activeOwner = "status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null and owner_id is null and roles=array['client']::text[]";
const dateMs = (day: string) => Date.parse(day + 'T00:00:00Z');
function validDay(day: string) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    day >= '1900-01-01' && day <= '9999-12-30' && Number.isFinite(dateMs(day)) &&
    new Date(dateMs(day)).toISOString().slice(0, 10) === day;
}
type Vehicle = { id: string; brand: string | null; model: string | null };
async function today(q: Queryable) {
  const row = await q.one<{ day: string }>("select to_char((statement_timestamp() at time zone 'Europe/Moscow')::date,'YYYY-MM-DD') as day");
  if (!row || !validDay(row.day)) throw Error('Invalid database civil day');
  return row.day;
}
async function current(source: FleetContractSource, q: Queryable, ownerId: string, vehicleId: string, asOf: string) {
  const s = await source.read(q, { ownerId, vehicleId, asOf });
  if (s.kind !== 'authorized' || s.complete !== true || s.ownerId !== ownerId ||
      s.vehicleId !== vehicleId || !uuid.test(s.organizationId)) return { status: 'unavailable' as const };
  const p = projectFleetContract({ organizationId: s.organizationId, vehicleId, asOf,
    complete: true, reminderDays: 0 }, s.revisions);
  if (p.status === 'unknown') return { status: 'unavailable' as const };
  if (p.status !== 'active') return { status: 'none' as const };
  if (!p.endsBefore || !validDay(p.endsBefore) || !uuid.test(p.contractId)) return { status: 'unavailable' as const };
  const day = new Date(dateMs(p.endsBefore) - DAY).toISOString().slice(0, 10);
  return { status: 'active' as const, organizationId: s.organizationId, contractId: p.contractId,
    revision: p.revision, kind: p.kind, day, leadDays: (dateMs(day) - dateMs(asOf)) / DAY };
}

/** Projection for composition with existing client calendar, not a second
 * calendar or historical forecast. One bounded current-garage snapshot. */
export async function fleetContractCalendar(db: Db, actor: AuthUser, source: FleetContractSource | undefined,
  from: string, to: string, after: string | null = null, limit = 50) {
  if (actor.status !== 'active' || actor.owner_id || actor.roles.length !== 1 || actor.roles[0] !== 'client')
    throw forbidden();
  if (!validDay(from) || !validDay(to) || to < from || dateMs(to) - dateMs(from) >= 62 * DAY ||
      !Number.isInteger(limit) || limit < 1 || limit > 100 || (after !== null && !uuid.test(after)))
    throw bad('bad_calendar_range');
  if (db.driver !== 'pg' || !source) return { coverage: 'unavailable' as const, items: [], nextCursor: null };
  return db.tx(async q => {
    await q.query('set transaction isolation level repeatable read');
    if (!await q.one(`select id from users where id=$1 and ${activeOwner}`, [actor.id])) throw forbidden();
    const asOf = await today(q);
    const vehicles = await q.query<Vehicle>(`select id,brand,model from vehicles where owner_id=$1
      and ($2::uuid is null or id>$2::uuid) order by id limit $3`, [actor.id, after, limit + 1]);
    const items: { vehicle_id: string; kind: 'contract_expiry'; contract_kind: 'rental' | 'leasing';
      day: string; brand: string | null; model: string | null; source: 'document_confirmed' }[] = [];
    let unknown = 0;
    for (const v of vehicles.slice(0, limit)) {
      const p = await current(source, q, actor.id, v.id, asOf);
      if (p.status === 'unavailable') { unknown++; continue; }
      if (p.status === 'active' && p.day >= from && p.day <= to)
        items.push({ vehicle_id: v.id, kind: 'contract_expiry', contract_kind: p.kind, day: p.day,
          brand: v.brand, model: v.model, source: 'document_confirmed' });
    }
    const nextCursor = vehicles.length > limit ? vehicles[limit - 1]!.id : null;
    items.sort((a,b) => a.day.localeCompare(b.day) || a.vehicle_id.localeCompare(b.vehicle_id));
    return { coverage: unknown || nextCursor || after ? 'partial' as const : 'complete' as const,
      asOf, items, nextCursor, unknownVehicles: unknown };
  });
}

/** Explicit internal opt-in only. Existing owner preferences, not new settings.
 * Re-read evidence under transaction and store receipt plus inbox atomically.
 * The verified source must lock current legal scope/evidence and coordinate
 * with contract writers; unique receipt prevents concurrent duplicate inserts. */
export async function storeFleetContractReminder(db: Db, source: FleetContractSource | undefined,
  enabled: boolean, ownerId: string, vehicleId: string) {
  if (enabled !== true || db.driver !== 'pg' || !source)
    return { status: 'disabled' as const, stored: false };
  if (!uuid.test(ownerId) || !uuid.test(vehicleId)) throw bad('invalid_contract_scope');
  return db.tx(async q => {
    await q.query('set transaction isolation level repeatable read');
    if (!await q.one('select id from vehicles where id=$1 and owner_id=$2 for update', [vehicleId, ownerId]))
      return { status: 'unavailable' as const, stored: false };
    if (!await q.one(`select id from users where id=$1 and ${activeOwner} for share`, [ownerId]))
      return { status: 'unavailable' as const, stored: false };
    const prefs = await q.one<{ lead_days: number[] }>(
      'select lead_days from fleet_maintenance_reminder_preferences where owner_id=$1 for share', [ownerId]);
    if (!prefs || !Array.isArray(prefs.lead_days) || !prefs.lead_days.length ||
        prefs.lead_days.length > 12 || prefs.lead_days.some(n => !Number.isInteger(n) || n < 0 || n > 366))
      return { status: 'not_due' as const, stored: false };
    const asOf = await today(q);
    const p = await current(source, q, ownerId, vehicleId, asOf);
    if (p.status !== 'active') return { status: p.status === 'unavailable' ? 'unavailable' as const : 'not_due' as const, stored: false };
    if (!prefs.lead_days.includes(p.leadDays)) return { status: 'not_due' as const, stored: false };
    const receipt = await q.one(`insert into fleet_contract_reminder_marks
      (organization_id,vehicle_id,contract_id,revision,recipient_id,lead_days)
      values($1,$2,$3,$4,$5,$6) on conflict do nothing returning revision`,
      [p.organizationId, vehicleId, p.contractId, p.revision, ownerId, p.leadDays]);
    if (!receipt) return { status: 'existing' as const, stored: false };
    // Generic inbox content survives loss of organization scope without
    // disclosing historical vehicle/contract/counterparty information.
    await q.query('insert into notifications(user_id,kind,title,body,data) values($1,$2,$3,$4,$5)',
      [ownerId, 'fleet_contract_due', 'Срок договора автопарка',
        'Откройте автопарк, чтобы проверить актуальные сроки договоров.', {}]);
    return { status: 'stored' as const, stored: true };
  });
}
