import { test } from "node:test";
import assert from "node:assert/strict";
import { compareFleetReplacement } from "../src/domain/fleetReplacementScenario.js";

const r = (low: number, high = low) => ({ low, high });
function example() {
  return {
    currency: "RUB", horizonMonths: 36,
    keep: { maintenance: r(100, 150), operation: r(200), downtime: r(20, 40),
      other: r(0), residualSale: r(30, 50) },
    replace: { maintenance: r(30), operation: r(100), downtime: r(0),
      other: r(0), residualSale: r(100, 120), purchase: r(300), immediateSale: r(100) },
    historical: { from: "2025-01-01", through: "2025-12-31",
      confirmedCost: 9999, coverage: "partial" },
  };
}

test("same-horizon range arithmetic subtracts sale proceeds in reverse order", () => {
  const result = compareFleetReplacement(example());
  assert.deepEqual(result.keep.netCost, r(270, 360));
  assert.deepEqual(result.replace.netCost, r(210, 230));
  assert.deepEqual(result.replacementMinusKeep, { low: -150, high: -40 });
  assert.equal(result.comparison, "replacement_range_lower");
  assert.equal(result.historical?.confirmedCost, 9999);
  assert.equal(result.historical?.coverage, "partial");
});

test("unknown cost is not zero; known alternative remains visible", () => {
  const e = example();
  const result = compareFleetReplacement({ ...e, keep: { ...e.keep, downtime: null } });
  assert.equal(result.keep.netCost, null);
  assert.deepEqual(result.keep.missing, ["downtime"]);
  assert.deepEqual(result.replace.netCost, r(210, 230));
  assert.equal(result.replacementMinusKeep, null);
  assert.equal(result.comparison, "unavailable");
});

test("overlap, exact equality and higher replacement cost are distinct", () => {
  const e = example();
  assert.equal(compareFleetReplacement({ ...e, replace: { ...e.replace, purchase: r(350, 500) } }).comparison,
    "ranges_overlap_or_touch");
  assert.equal(compareFleetReplacement({ ...e, replace: { ...e.replace, purchase: r(800) } }).comparison,
    "keep_range_lower");
  const zero = { maintenance: r(0), operation: r(0), downtime: r(0), other: r(0), residualSale: r(0) };
  assert.equal(compareFleetReplacement({ ...e, keep: zero,
    replace: { ...zero, purchase: r(0), immediateSale: r(0) } }).comparison, "equal");
});

test("reject malformed inputs, reversed bounds, unsupported currencies and dates", () => {
  const e = example();
  for (const patch of [
    { currency: "USD" }, { horizonMonths: 0 }, { horizonMonths: 121 },
    { keep: { ...e.keep, maintenance: r(20, 10) } },
    { keep: { ...e.keep, maintenance: r(-1) } },
    { keep: { ...e.keep, maintenance: r(1.5) } },
    { keep: { ...e.keep, maintenance: r(Number.MAX_SAFE_INTEGER) } },
    { keep: { ...e.keep, maintenance: undefined } },
    { historical: { ...e.historical, from: "2025-02-30" } },
    { companyId: "unexpected" },
  ]) assert.throws(() => compareFleetReplacement({ ...e, ...patch }));
});

test("negative net costs remain visible instead of clamping proceeds", () => {
  const e = example();
  const result = compareFleetReplacement({ ...e, keep: { ...e.keep, residualSale: r(500) } });
  assert.deepEqual(result.keep.netCost, { low: -180, high: -110 });
});
