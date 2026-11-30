import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, forbidden, type AuthUser } from '../http/router.ts';
import { compareFleetReplacement, fleetReplacementInput } from '../domain/fleetReplacementScenario.ts';
import { FleetCostReport, type FleetCostSource } from './fleetCostReport.ts';
import { fleetCostOrderLedgerSource } from './fleetCostOrderLedgerSource.ts';

const uuid = z.string().uuid().refine(s => s === s.toLowerCase());
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const windowSchema = z.object({ from: date, toExclusive: date }).strict();
const requestSchema = z.object({
  vehicleId: uuid,
  periods: z.tuple([windowSchema, windowSchema]),
  scenario: fleetReplacementInput.omit({ historical: true }),
}).strict();
const todayMoscow = (ms: number) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find(p => p.type === type)?.value;
  return [get('year'), get('month'), get('day')].join('-');
};

export class FleetReplacementReport {
  private costs: FleetCostReport;
  constructor(private readonly db: Db, source: FleetCostSource = fleetCostOrderLedgerSource,
    private readonly clock: () => number = Date.now) {
    this.costs = new FleetCostReport(db, source);
  }

  async read(actor: AuthUser, input: unknown) {
    if (this.db.driver !== 'pg' || actor.status !== 'active' || actor.owner_id !== null ||
        !actor.roles.includes('client') || actor.roles.includes('driver')) throw forbidden();
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) throw bad('validation', 'Проверьте параметры сравнения');
    const { vehicleId, periods, scenario } = parsed.data;
    const today = todayMoscow(this.clock());
    if (periods.some(p => p.toExclusive > today))
      throw bad('validation', 'История должна содержать только завершённые дни');
    // No HTTP-supplied historical fact is accepted. Keep posted movements
    // separate even when a source marks its own slice complete.
    const forecast = compareFleetReplacement({ ...scenario, historical: null });
    const report = await this.costs.read(actor, { vehicleIds: [vehicleId], periods });
    if (report.rejectedRows !== 0 || report.conflictingOperations !== 0)
      throw Error('Inconsistent scoped fleet cost evidence');
    const historical = report.periods.map(p => {
      const row = p.vehicles[0];
      if (!row || row.vehicleId !== vehicleId || p.vehicles.length !== 1)
        throw Error('Unexpected vehicle in fleet cost report');
      const observed = row.breakdown.some(b => b.details.some(d => d.kind === 'actual'));
      return {
        from: p.period.from, toExclusive: p.period.toExclusive,
        coverage: p.coverage.actual === 'unavailable' ? 'unavailable' as const : 'partial' as const,
        observedKopecks: observed && p.coverage.actual !== 'unavailable' ? row.actualObservedKopecks : null,
      };
    });
    // The historical query's snapshot checks live ownership before reading.
    // Recheck after it closes to reduce stale-role/transfer disclosure.
    const stillOwner = await this.db.one<{ id: string }>(
      `select u.id from users u join vehicles v on v.owner_id=u.id
        where u.id=$1 and v.id=$2 and u.status='active'
        and 'client'=any(u.roles) and not ('driver'=any(u.roles)) and u.owner_id is null
        and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null`,
      [actor.id, vehicleId]);
    if (stillOwner?.id !== actor.id) throw forbidden();
    return {
      vehicleId, forecast,
      history: { source: 'order_ledger' as const, bankVerified: false as const,
        fullCostVerified: false as const, periods: historical },
    };
  }
}
