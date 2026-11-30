// P9-18: read-only comparison of verified external-service expenditure.
export interface CostWindow {
  serviceKey: string;
  currency: string;
  startDay: string; // inclusive UTC calendar day
  endDay: string; // exclusive UTC calendar day
  complete: boolean;
  amountMinor: number | null; // actual reconciled cost in currency minor units
  usage: { unit: string; count: number } | null;
}

export interface CostThreshold {
  minimumIncreaseMinor: number; // positive absolute noise floor
  increaseBps: number; // positive relative threshold, 10000 = 100%
}

type UnknownReason = 'invalid_input' | 'different_scope' | 'incomparable_periods' | 'incomplete_data';
type UsageComparison = 'unknown' | 'unchanged' | 'increased' | 'decreased';
type UnitCostComparison = 'unknown' | 'unchanged' | 'increased' | 'decreased';

export type CostAnomaly =
  | { status: 'unknown'; reason: UnknownReason }
  | {
      status: 'normal' | 'increase' | 'new_spend';
      deltaMinor: number;
      growthBps: number | null;
      baselineMinor: number;
      currentMinor: number;
      currency: string;
      usageComparison: UsageComparison;
      unitCostComparison: UnitCostComparison;
    };

const natural = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const positive = (n: unknown): n is number => natural(n) && n > 0;
const key = (s: unknown): s is string =>
  typeof s === 'string' && s.length > 0 && s.length <= 128 && s.trim() === s;
function day(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value
    ? ms / 86400000 : null;
}
function validWindow(w: CostWindow): boolean {
  return !!w && key(w.serviceKey) && typeof w.currency === 'string' &&
    /^[A-Z]{3}$/.test(w.currency) && typeof w.complete === 'boolean' &&
    (w.amountMinor === null || natural(w.amountMinor)) &&
    (w.usage === null || (!!w.usage && key(w.usage.unit) && natural(w.usage.count)));
}
function direction(a: bigint, b: bigint): 'unchanged' | 'increased' | 'decreased' {
  return b === a ? 'unchanged' : b > a ? 'increased' : 'decreased';
}

export function compareExternalCost(
  baseline: CostWindow, current: CostWindow, policy: CostThreshold, asOfDay: string,
): CostAnomaly {
  const unknown = (reason: UnknownReason): CostAnomaly => ({ status: 'unknown', reason });
  if (!validWindow(baseline) || !validWindow(current) || !policy ||
      !positive(policy.minimumIncreaseMinor) || !positive(policy.increaseBps)) {
    return unknown('invalid_input');
  }
  if (baseline.serviceKey !== current.serviceKey || baseline.currency !== current.currency) {
    return unknown('different_scope');
  }
  const b0 = day(baseline.startDay), b1 = day(baseline.endDay);
  const c0 = day(current.startDay), c1 = day(current.endDay), asOf = day(asOfDay);
  if (b0 === null || b1 === null || c0 === null || c1 === null || asOf === null ||
      b0 >= b1 || c0 >= c1 || b1 > c0 || c1 > asOf || b1 - b0 !== c1 - c0) {
    return unknown('incomparable_periods');
  }
  if (!baseline.complete || !current.complete ||
      baseline.amountMinor === null || current.amountMinor === null) {
    return unknown('incomplete_data');
  }
  const before = BigInt(baseline.amountMinor), after = BigInt(current.amountMinor);
  const delta = after - before;
  const absoluteMet = delta >= BigInt(policy.minimumIncreaseMinor);
  const relativeMet = before > 0n && delta * 10000n >= before * BigInt(policy.increaseBps);
  const status = absoluteMet
    ? before === 0n ? 'new_spend' : relativeMet ? 'increase' : 'normal'
    : 'normal';
  const growth = before === 0n ? null : delta * 10000n / before;
  // Do not return an unsafe number; classification still uses exact integer arithmetic.
  const safeGrowth = growth !== null && growth >= -BigInt(Number.MAX_SAFE_INTEGER) &&
    growth <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(growth) : null;

  let usageComparison: UsageComparison = 'unknown';
  let unitCostComparison: UnitCostComparison = 'unknown';
  if (baseline.usage && current.usage && baseline.usage.unit === current.usage.unit) {
    const u0 = BigInt(baseline.usage.count), u1 = BigInt(current.usage.count);
    usageComparison = direction(u0, u1);
    // Compare exact unit-cost ratios without division/rounding; zero usage has no rate.
    if (u0 > 0n && u1 > 0n) unitCostComparison = direction(before * u1, after * u0);
  }
  return {
    status, deltaMinor: Number(delta), growthBps: safeGrowth,
    baselineMinor: baseline.amountMinor, currentMinor: current.amountMinor,
    currency: baseline.currency, usageComparison, unitCostComparison,
  };
}
