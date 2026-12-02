import { compareExternalCost, type CostAnomaly, type CostThreshold, type CostWindow } from './externalCostAnomaly.ts';

// An adapter contract for the canonical finance source, NOT a new ledger.
// Only a trusted server-side reader may construct evidence and certify coverage.
export interface ExpenseScope {
  accountingKey: string; // legal/accounting perimeter, not a client-supplied filter
  serviceKey: string;
  currency: string;
}
export interface ExpensePeriod extends ExpenseScope {
  startDay: string;
  endDay: string; // exclusive UTC day
}
export interface ExpenseFact extends ExpenseScope {
  operationKey: string; // unique canonical posting identifier, not invoice number
  sourceRef: string; // opaque reference to authorized underlying evidence
  day: string; // accounting attribution day, per canonical policy
  state: 'reconciled' | 'pending' | 'estimate';
  category: 'fixed' | 'variable' | 'unclassified';
  kind: 'charge' | 'credit';
  amountMinor: number;
}
export interface ExpenseCoverage extends ExpenseScope {
  day: string;
  complete: boolean;
  usage: { unit: string; count: number } | null; // complete day usage only
}
export type ExpenseProjection =
  | { status: 'unknown'; reason: 'invalid_input' | 'scope_mismatch' | 'coverage_gap' |
      'duplicate_evidence' | 'unreconciled' | 'unsupported_total' }
  | {
      status: 'complete';
      accountingKey: string;
      window: CostWindow;
      actual: {
        chargesMinor: number; creditsMinor: number;
        fixedNetMinor: number; variableNetMinor: number; unclassifiedNetMinor: number;
      };
      estimateCount: number; // estimates intentionally excluded from actuals
      evidenceRefs: string[];
    };

const natural = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const key = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 128 && v.trim() === v;
const max = BigInt(Number.MAX_SAFE_INTEGER);
const safe = (v: bigint) => v >= -max && v <= max;
function day(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value
    ? ms / 86400000 : null;
}
function scopeValid(v: ExpenseScope): boolean {
  return !!v && key(v.accountingKey) && key(v.serviceKey) &&
    typeof v.currency === 'string' && /^[A-Z]{3}$/.test(v.currency);
}
function sameScope(a: ExpenseScope, b: ExpenseScope): boolean {
  return a.accountingKey === b.accountingKey && a.serviceKey === b.serviceKey && a.currency === b.currency;
}

export function projectExternalCost(
  period: ExpensePeriod,
  facts: readonly ExpenseFact[],
  coverage: readonly ExpenseCoverage[],
  asOfDay: string,
): ExpenseProjection {
  const unknown = (reason: Extract<ExpenseProjection, {status: 'unknown'}>['reason']): ExpenseProjection =>
    ({ status: 'unknown', reason });
  if (!scopeValid(period) || !Array.isArray(facts) || !Array.isArray(coverage) ||
      facts.length > 100000 || coverage.length > 366) return unknown('invalid_input');
  const start = day(period.startDay), end = day(period.endDay), asOf = day(asOfDay);
  if (start === null || end === null || asOf === null || start >= end ||
      end > asOf || end - start > 366) return unknown('invalid_input');

  const covered = new Set<number>();
  let usageComplete = true;
  let unit: string | null = null;
  let count = 0n;
  for (const row of coverage as readonly ExpenseCoverage[]) {
    if (!scopeValid(row)) return unknown('invalid_input');
    if (!sameScope(period, row)) return unknown('scope_mismatch');
    const d = day(row.day);
    if (d === null || d < start || d >= end || typeof row.complete !== 'boolean') return unknown('invalid_input');
    if (covered.has(d)) return unknown('duplicate_evidence');
    if (!row.complete) return unknown('coverage_gap');
    covered.add(d);
    if (row.usage === null) usageComplete = false;
    else {
      if (!row.usage || !key(row.usage.unit) || !natural(row.usage.count)) return unknown('invalid_input');
      if (unit !== null && unit !== row.usage.unit) usageComplete = false;
      unit = row.usage.unit;
      count += BigInt(row.usage.count);
    }
  }
  if (covered.size !== end - start) return unknown('coverage_gap');

  const operations = new Set<string>();
  const references = new Set<string>();
  let charges = 0n, credits = 0n, estimateCount = 0;
  const categories = { fixed: 0n, variable: 0n, unclassified: 0n };
  for (const row of facts as readonly ExpenseFact[]) {
    if (!scopeValid(row)) return unknown('invalid_input');
    if (!sameScope(period, row)) return unknown('scope_mismatch');
    const d = day(row.day);
    if (d === null || d < start || d >= end || !key(row.operationKey) ||
        !key(row.sourceRef) || !natural(row.amountMinor) ||
        !['reconciled', 'pending', 'estimate'].includes(row.state) ||
        !['fixed', 'variable', 'unclassified'].includes(row.category) ||
        !['charge', 'credit'].includes(row.kind)) return unknown('invalid_input');
    if (operations.has(row.operationKey)) return unknown('duplicate_evidence');
    operations.add(row.operationKey);
    if (row.state === 'pending') return unknown('unreconciled');
    if (row.state === 'estimate') { estimateCount++; continue; }
    references.add(row.sourceRef);
    const amount = BigInt(row.amountMinor);
    if (row.kind === 'charge') charges += amount;
    else credits += amount;
    categories[row.category] += row.kind === 'charge' ? amount : -amount;
  }
  const net = charges - credits;
  if (net < 0n || ![net, charges, credits, ...Object.values(categories)].every(safe)) {
    return unknown('unsupported_total');
  }
  return {
    status: 'complete', accountingKey: period.accountingKey,
    window: {
      serviceKey: period.serviceKey, currency: period.currency,
      startDay: period.startDay, endDay: period.endDay, complete: true, amountMinor: Number(net),
      usage: usageComplete && unit !== null && safe(count) ? {unit, count: Number(count)} : null,
    },
    actual: {
      chargesMinor: Number(charges), creditsMinor: Number(credits),
      fixedNetMinor: Number(categories.fixed), variableNetMinor: Number(categories.variable),
      unclassifiedNetMinor: Number(categories.unclassified),
    },
    estimateCount, evidenceRefs: [...references].sort(),
  };
}

// A source-integrated comparison cannot accidentally compare different legal entities.
export function compareProjectedExternalCost(
  baseline: ExpenseProjection, current: ExpenseProjection, policy: CostThreshold, asOfDay: string,
): CostAnomaly {
  if (baseline.status !== 'complete' || current.status !== 'complete') {
    return { status: 'unknown', reason: 'incomplete_data' };
  }
  if (baseline.accountingKey !== current.accountingKey) return { status: 'unknown', reason: 'different_scope' };
  return compareExternalCost(baseline.window, current.window, policy, asOfDay);
}
