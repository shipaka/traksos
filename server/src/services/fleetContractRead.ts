import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { projectFleetContract, type FleetContractRevision } from '../domain/fleetContractPolicy.ts';

// Only a trusted, same-transaction canonical adapter can establish the current
// legal entity and the rights to its contract records. A garage owner account
// is not itself proof of a legal organization's identity or document access.
export type ContractSourceResult =
  | { kind: 'unavailable' }
  | { kind: 'authorized'; ownerId: string; organizationId: string; vehicleId: string;
      complete: boolean; revisions: readonly FleetContractRevision[] };
export interface FleetContractSource {
  read(q: Queryable, scope: { ownerId: string; vehicleId: string; asOf: string }): Promise<ContractSourceResult>;
}
export interface FleetContractPolicy {
  reminderDays: number; // explicit deployment-owned policy, no default
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function moscowDay(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const field = (type: 'year' | 'month' | 'day') => parts.find(x => x.type === type)?.value;
  return [field('year'), field('month'), field('day')].join('-');
}
function lastDay(exclusive: string): string {
  return new Date(Date.parse(exclusive + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
}
export class FleetContractRead {
  constructor(private readonly db: Db, private readonly policy?: Readonly<FleetContractPolicy>,
    private readonly source?: FleetContractSource, private readonly now: () => Date = () => new Date()) {}

  async read(actor: AuthUser, vehicleId: string) {
    if (actor.status !== 'active' || actor.owner_id || !actor.roles.includes('client') ||
        actor.roles.includes('driver')) throw forbidden();
    if (typeof vehicleId !== 'string' || !uuid.test(vehicleId)) throw notFound();
    if (this.db.driver !== 'pg') throw bad('contract_store_unavailable', 'Данные договоров недоступны');
    const asOf = moscowDay(this.now());
    const reminderDays = this.policy?.reminderDays;
    return this.db.tx(async q => {
      // The account and vehicle locks serialize with updates/deletion using
      // these same rows. The adapter must additionally enforce current
      // legal-entity membership and documentary scope inside this snapshot.
      await q.query('set transaction isolation level repeatable read');
      const live = await q.one<{ id: string }>(
        `select id from users where id=$1 and status='active'
          and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
          and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,
        [actor.id]);
      if (!live || live.id !== actor.id) throw forbidden();
      const vehicle = await q.one<{ id: string }>(
        'select id from vehicles where id=$1 and owner_id=$2 for share', [vehicleId, live.id]);
      if (!vehicle) throw notFound();
      const scope = { vehicleId: vehicle.id, asOf, timezone: 'Europe/Moscow' as const };
      const unavailable = () => ({ ...scope, status: 'unavailable' as const, contract: null, calendar: null });
      if (!this.source || reminderDays === undefined || !Number.isSafeInteger(reminderDays) ||
          reminderDays < 0 || reminderDays > 366) return unavailable();
      const snapshot = await this.source.read(q, { ownerId: live.id, vehicleId: vehicle.id, asOf });
      if (snapshot.kind !== 'authorized') return unavailable();
      if (snapshot.ownerId !== live.id || snapshot.vehicleId !== vehicle.id) throw forbidden();
      const projected = projectFleetContract({
        organizationId: snapshot.organizationId, vehicleId: vehicle.id, asOf,
        reminderDays, complete: snapshot.complete,
      }, snapshot.revisions);
      if (projected.status === 'unknown') return unavailable();
      if (projected.status === 'no_active_contract')
        return { ...scope, status: projected.status, nextStart: projected.nextStart, contract: null, calendar: null };
      if (projected.endsBefore === null || projected.remainingDays === null) return unavailable();
      // No document IDs, counterparties, payment terms, or account-level
      // legal identity in this summary. Calendar candidate is not a booking,
      // persisted reminder, or confirmation that a notification was sent.
      const contract = { kind: projected.kind, startsOn: projected.startsOn,
        endsBefore: projected.endsBefore, lastContractDay: lastDay(projected.endsBefore),
        remainingDays: projected.remainingDays, repair: projected.repair, maintenance: projected.maintenance };
      return { ...scope, status: 'active' as const, contract,
        calendar: { kind: 'contract_expiry' as const, vehicleId: vehicle.id,
          day: contract.lastContractDay, confirmedDate: true as const,
          reminderCandidate: projected.expiry === 'upcoming' } };
    });
  }
}
