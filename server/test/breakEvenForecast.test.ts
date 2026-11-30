import test from 'node:test';
import assert from 'node:assert/strict';
import { breakEvenForecast, type BreakEvenInput } from '../src/domain/breakEvenForecast.ts';
function fixture(): BreakEvenInput {
  return {
    currency: 'RUB', forecastDays: 30, fixedCostsMinor: 100001, historical: null,
    assumptions: {
      low: { orders: 10, ownRevenuePerOrderMinor: 10000, variableCostPerOrderMinor: 5000 },
      base: { orders: 21, ownRevenuePerOrderMinor: 10000, variableCostPerOrderMinor: 5000 },
      high: { orders: 30, ownRevenuePerOrderMinor: 10000, variableCostPerOrderMinor: 5000 }
    }
  };
}
test('exact threshold rounds orders up, separates fixed and variable costs', () => {
  const r = breakEvenForecast(fixture());
  assert.equal(r.scenarios.base.breakEvenOrders, '21');
  assert.equal(r.scenarios.base.totalCostsMinor, '205001');
  assert.equal(r.scenarios.base.projectedResultMinor, '4999');
  assert.equal(r.scenarios.low.projectedResultMinor, '-50001');
  assert.equal(r.scenarios.high.projectedResultMinor, '49999');
  assert.equal(r.historical, null);
});
test('nonpositive margin never produces a misleading threshold', () => {
  const x = fixture();
  x.assumptions.base.variableCostPerOrderMinor = 10000;
  x.assumptions.high.variableCostPerOrderMinor = 20000;
  const r = breakEvenForecast(x);
  assert.equal(r.scenarios.base.breakEvenOrders, null);
  assert.equal(r.scenarios.high.thresholdStatus, 'nonpositive_contribution');
  assert.equal(r.scenarioRange.lowerMinor, '-400001');
  assert.equal(r.scenarioRange.upperMinor, '-50001');
});
test('partial actual evidence never claims a complete historical result', () => {
  const x = fixture();
  x.historical = { periodLabel:'2026-10', sourceRef:'ledger:snapshot:1', coverage:'partial',
    ownRevenueMinor: 50000, fixedCostsMinor: 10000, variableCostsMinor: 5000 };
  assert.equal(breakEvenForecast(x).historical?.confirmedPeriodResultMinor, null);
  x.historical.coverage = 'complete';
  assert.equal(breakEvenForecast(x).historical?.confirmedPeriodResultMinor, '35000');
  x.historical.ownRevenueMinor = -100;
  assert.equal(breakEvenForecast(x).historical?.confirmedPeriodResultMinor, '-15100');
});
test('large products remain exact and serializable', () => {
  const x = fixture();
  x.assumptions.high = { orders: Number.MAX_SAFE_INTEGER, ownRevenuePerOrderMinor: Number.MAX_SAFE_INTEGER, variableCostPerOrderMinor: 0 };
  const r = breakEvenForecast(x);
  assert.equal(r.scenarios.high.ownRevenueMinor, (BigInt(Number.MAX_SAFE_INTEGER)**2n).toString());
  assert.doesNotThrow(() => JSON.stringify(r));
});
test('zero fixed costs with positive margin gives threshold zero', () => {
  const x = fixture();
  x.fixedCostsMinor = 0;
  x.assumptions.low.orders = 0;
  const r = breakEvenForecast(x);
  assert.equal(r.scenarios.low.breakEvenOrders, '0');
  assert.equal(r.scenarios.low.projectedStatus, 'balanced');
});
test('rejects fractional, unsafe, negative or inconsistent assumptions', () => {
  for (const bad of [-1, 0.1, NaN, Number.MAX_SAFE_INTEGER+1]) {
    const x = fixture();
    x.fixedCostsMinor = bad;
    assert.throws(() => breakEvenForecast(x), RangeError);
  }
  const x = fixture();
  x.assumptions.low.orders = 100;
  assert.throws(() => breakEvenForecast(x), RangeError);
  const y = fixture();
  y.forecastDays = 0;
  assert.throws(() => breakEvenForecast(y), RangeError);
});
