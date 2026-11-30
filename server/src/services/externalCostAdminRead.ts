import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, type AuthUser } from '../http/router.ts';
import { config } from '../config.ts';
import {
  projectExternalCost, compareProjectedExternalCost,
  type ExpenseScope, type ExpensePeriod, type ExpenseFact, type ExpenseCoverage, type ExpenseProjection,
} from '../domain/externalCostEvidence.ts';
import type { CostThreshold } from '../domain/externalCostAnomaly.ts';

export interface ExternalCostQuery extends ExpenseScope {
  baselineStartDay: string;
  baselineEndDay: string;
  currentStartDay: string;
  currentEndDay: string;
}
interface PeriodEvidence {
  facts: readonly ExpenseFact[];
  coverage: readonly ExpenseCoverage[];
}
export type ExternalCostSnapshot =
  | { status: 'denied' | 'unavailable' }
  | {
      status: 'ready';
      scope: ExpenseScope;
      baseline: PeriodEvidence;
      current: PeriodEvidence;
      policy: CostThreshold | null;
    };

/** Trusted canonical reader. Must check the actor's current financial scope,
 * fetch both periods, coverage and policy in ONE consistent DB snapshot,
 * reject incomplete pagination, and never perform writes or remote calls.
 * No HTTP input may construct this snapshot or certify coverage.
 */
export interface ExternalCostSource {
  readAuthorizedSnapshot(q: Queryable, actorId: string, input: ExternalCostQuery): Promise<ExternalCostSnapshot>;
}

const identifier = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(v);
function day(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const ms = Date.parse(v + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v ? ms / 86400000 : null;
}
export function validateExternalCostQuery(input: ExternalCostQuery, asOfDay: string) {
  if (!input || !identifier(input.accountingKey) || !identifier(input.serviceKey) ||
      typeof input.currency !== 'string' || !/^[A-Z]{3}$/.test(input.currency)) {
    throw bad('invalid_expense_scope', 'Укажите учётную область, сервис и валюту.');
  }
  const b0 = day(input.baselineStartDay), b1 = day(input.baselineEndDay);
  const c0 = day(input.currentStartDay), c1 = day(input.currentEndDay), asOf = day(asOfDay);
  if (b0 === null || b1 === null || c0 === null || c1 === null || asOf === null ||
      b0 >= b1 || b1 > c0 || c0 >= c1 || c1 > asOf || b1 - b0 !== c1 - c0 || b1 - b0 > 366) {
    throw bad('invalid_expense_period', 'Нужны завершённые непересекающиеся периоды одинаковой длительности (до 366 дней).');
  }
}
export function externalCostPeriod(input: ExternalCostQuery, current: boolean): ExpensePeriod {
  return {
    accountingKey: input.accountingKey, serviceKey: input.serviceKey, currency: input.currency,
    startDay: current ? input.currentStartDay : input.baselineStartDay,
    endDay: current ? input.currentEndDay : input.baselineEndDay,
  };
}
function publicProjection(p: ExpenseProjection) {
  if (p.status === 'unknown') return p;
  // No posting identifiers, raw invoices, provider metadata or credentials in DTO.
  const { evidenceRefs, ...summary } = p;
  return { ...summary, evidenceCount: evidenceRefs.length };
}
function policyValid(p: CostThreshold | null): p is CostThreshold {
  return !!p && Number.isSafeInteger(p.minimumIncreaseMinor) && p.minimumIncreaseMinor > 0 &&
    Number.isSafeInteger(p.increaseBps) && p.increaseBps > 0;
}

export async function readExternalCostAdmin(
  db: Db, source: ExternalCostSource, actor: AuthUser, input: ExternalCostQuery,
  now: () => Date = () => new Date(),
) {
  // Preview and sandbox accounts must never see real platform costs.
  if (config.sandboxInstance || !actor || actor.status !== 'active' || !actor.roles.includes('admin')) throw forbidden();
  const asOfDay = now().toISOString().slice(0, 10);
  validateExternalCostQuery(input, asOfDay);
  // Only explicitly picked fields reach the trusted reader; no extra HTTP data.
  const request: ExternalCostQuery = {
    accountingKey: input.accountingKey, serviceKey: input.serviceKey, currency: input.currency,
    baselineStartDay: input.baselineStartDay, baselineEndDay: input.baselineEndDay,
    currentStartDay: input.currentStartDay, currentEndDay: input.currentEndDay,
  };
  return db.tx(async q => {
    const live = await q.one<{id: string}>(`select id from users
      where id=$1 and status='active' and deleted_at is null
        and 'admin'=any(roles) and admin_preview_until is null for share`, [actor.id]);
    if (!live) throw forbidden();
    const snapshot = await source.readAuthorizedSnapshot(q, actor.id, request);
    if (snapshot.status === 'denied') throw forbidden();
    if (snapshot.status !== 'ready') return { status: 'unknown' as const, reason: 'source_unavailable' as const };
    if (snapshot.scope.accountingKey !== request.accountingKey ||
        snapshot.scope.serviceKey !== request.serviceKey || snapshot.scope.currency !== request.currency) {
      return { status: 'unknown' as const, reason: 'scope_mismatch' as const };
    }
    const baseline = projectExternalCost(externalCostPeriod(request, false), snapshot.baseline.facts, snapshot.baseline.coverage, asOfDay);
    const current = projectExternalCost(externalCostPeriod(request, true), snapshot.current.facts, snapshot.current.coverage, asOfDay);
    // A canonical posting cannot be attributed to two disjoint accounting periods.
    if (baseline.status === 'complete' && current.status === 'complete') {
      const earlier = new Set(snapshot.baseline.facts.map(f => f.operationKey));
      if (snapshot.current.facts.some(f => earlier.has(f.operationKey))) {
        return { status: 'unknown' as const, reason: 'cross_period_duplicate' as const };
      }
    }
    const policy = policyValid(snapshot.policy) ? {
      minimumIncreaseMinor: snapshot.policy.minimumIncreaseMinor, increaseBps: snapshot.policy.increaseBps,
    } : null;
    return {
      status: 'report' as const, scope: { accountingKey: request.accountingKey, serviceKey: request.serviceKey, currency: request.currency },
      asOfDay,
      baseline: publicProjection(baseline), current: publicProjection(current),
      policy,
      anomaly: policy
        ? compareProjectedExternalCost(baseline, current, policy, asOfDay)
        : { status: 'unknown' as const, reason: 'policy_unavailable' as const },
    };
  });
}
