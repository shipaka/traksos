/**
 * P9-20: read-only scenario arithmetic, not accounting recognition or a payment
 * instruction. All amounts are RUB minor units; decimal strings preserve exact
 * results across JSON boundaries. Historical inputs must come from the canonical
 * financial evidence adapter, never gross order turnover or transit funds.
 */
export interface HistoricalEconomics {
  periodLabel: string;
  sourceRef: string;
  coverage: 'complete' | 'partial';
  ownRevenueMinor: number;
  fixedCostsMinor: number;
  variableCostsMinor: number;
}
export interface DemandAssumption {
  orders: number;
  ownRevenuePerOrderMinor: number;
  variableCostPerOrderMinor: number;
}
export interface BreakEvenInput {
  currency: 'RUB';
  forecastDays: number;
  fixedCostsMinor: number;
  historical: HistoricalEconomics | null;
  assumptions: {
    low: DemandAssumption;
    base: DemandAssumption;
    high: DemandAssumption;
  };
}
function integer(value: number, name: string, signed = false): bigint {
  if (!Number.isSafeInteger(value) || (!signed && value < 0)) {
    throw new RangeError(name + ' must be a safe integer in the permitted range');
  }
  return BigInt(value);
}
function label(value: string, name: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) {
    throw new RangeError(name + ' is required');
  }
  return value.trim();
}
function scenario(input: DemandAssumption, fixed: bigint) {
  const orders = integer(input.orders, 'orders');
  const unitRevenue = integer(input.ownRevenuePerOrderMinor, 'ownRevenuePerOrderMinor');
  const unitCost = integer(input.variableCostPerOrderMinor, 'variableCostPerOrderMinor');
  const contribution = unitRevenue - unitCost;
  const revenue = orders * unitRevenue;
  const variable = orders * unitCost;
  const result = revenue - variable - fixed;
  // Zero/negative unit contribution cannot cover positive fixed costs by scaling.
  // Even with zero fixed costs it is not a sustainable positive-margin threshold.
  const threshold = contribution > 0n ? (fixed + contribution - 1n) / contribution : null;
  return {
    assumption: { ...input },
    ownRevenueMinor: revenue.toString(),
    variableCostsMinor: variable.toString(),
    fixedCostsMinor: fixed.toString(),
    totalCostsMinor: (variable + fixed).toString(),
    contributionPerOrderMinor: contribution.toString(),
    projectedResultMinor: result.toString(),
    breakEvenOrders: threshold === null ? null : threshold.toString(),
    thresholdStatus: threshold === null ? 'nonpositive_contribution' as const : 'computed' as const,
    projectedStatus: result < 0n ? 'loss' as const : result > 0n ? 'surplus' as const : 'balanced' as const
  };
}
export function breakEvenForecast(input: BreakEvenInput) {
  if (input.currency !== 'RUB') throw new RangeError('unsupported currency');
  if (!Number.isSafeInteger(input.forecastDays) || input.forecastDays < 1 || input.forecastDays > 366) {
    throw new RangeError('forecastDays must be 1..366');
  }
  const fixed = integer(input.fixedCostsMinor, 'fixedCostsMinor');
  const { low, base, high } = input.assumptions;
  if (!(low.orders <= base.orders && base.orders <= high.orders)) {
    throw new RangeError('demand scenarios must be ordered');
  }
  const scenarios = { low: scenario(low, fixed), base: scenario(base, fixed), high: scenario(high, fixed) };
  const outcomes = Object.values(scenarios).map(s => BigInt(s.projectedResultMinor));
  const lower = outcomes.reduce((a,b) => a < b ? a : b);
  const upper = outcomes.reduce((a,b) => a > b ? a : b);
  const h = input.historical;
  let historical = null;
  if (h !== null) {
    if (h.coverage !== 'complete' && h.coverage !== 'partial') throw new RangeError('invalid coverage');
    const revenue = integer(h.ownRevenueMinor, 'historical revenue', true);
    const fixedCost = integer(h.fixedCostsMinor, 'historical fixed costs');
    const variableCost = integer(h.variableCostsMinor, 'historical variable costs');
    historical = {
      periodLabel: label(h.periodLabel, 'periodLabel'),
      sourceRef: label(h.sourceRef, 'sourceRef'),
      coverage: h.coverage,
      observedOwnRevenueMinor: revenue.toString(),
      observedFixedCostsMinor: fixedCost.toString(),
      observedVariableCostsMinor: variableCost.toString(),
      confirmedPeriodResultMinor: h.coverage === 'complete' ? (revenue-fixedCost-variableCost).toString() : null
    };
  }
  return {
    currency: input.currency,
    forecastDays: input.forecastDays,
    historical,
    scenarios,
    scenarioRange: { lowerMinor: lower.toString(), upperMinor: upper.toString(), kind: 'assumption_range_not_confidence_interval' as const },
    kind: 'illustrative_forecast' as const
  };
}
