import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateObservedLtv, type ObservedLtvInput, type LtvEntry } from "../src/domain/customerLifetimeValue.ts";

const fee: LtvEntry = { id: "fee1", customerId: "a", currency: "RUB",
  recognizedOn: "2026-10-10", kind: "platform_fee", minor: "100001" };
const refund: LtvEntry = { id: "refund1", customerId: "a", currency: "RUB",
  recognizedOn: "2026-11-02", kind: "fee_refund", minor: "20000", originalFeeId: "fee1" };
const cost: LtvEntry = { id: "cost1", customerId: "a", currency: "RUB",
  recognizedOn: "2026-11-03", kind: "attributable_cost", minor: "1000" };
function input(overrides: Partial<ObservedLtvInput> = {}): ObservedLtvInput {
  return { cohortStart: "2026-10-01", cohortEnd: "2026-11-01", observedThrough: "2026-11-30",
    currency: "RUB", membershipCoverage: "complete", revenueCoverage: "complete", costCoverage: "complete",
    members: [{ id: "a", acquiredOn: "2026-10-02" }, { id: "b", acquiredOn: "2026-10-03" }],
    entries: [refund, fee, cost], ...overrides };
}
test("exact observed fee revenue includes inactive acquired customers and linked refunds", () => {
  const result = calculateObservedLtv(input());
  assert.equal(result.confirmedFeesMinor, "100001");
  assert.equal(result.confirmedRefundsMinor, "20000");
  assert.equal(result.netRevenueMinor, "80001");
  assert.deepEqual(result.observedLtv, { numeratorMinor: "80001", denominator: 2 });
  assert.equal(result.contributionMinor, "79001");
  assert.equal(JSON.stringify(result).includes("fee1"), false);
});
test("missing costs never masquerade as zero or profit", () => {
  const r = calculateObservedLtv(input({ costCoverage: "unknown", entries: [fee, refund] }));
  assert.equal(r.netRevenueMinor, "80001");
  assert.equal(r.attributableCostsMinor, null);
  assert.equal(r.contributionMinor, null);
});
test("partial revenue and unknown membership suppress misleading totals", () => {
  const r = calculateObservedLtv(input({ revenueCoverage: "partial", entries: [refund] }));
  assert.equal(r.status, "incomplete");
  assert.equal(r.customers, 2);
  assert.equal(r.netRevenueMinor, null);
  assert.equal(r.observedLtv, null);
  assert.equal(calculateObservedLtv(input({ membershipCoverage: "unknown" })).customers, null);
});
test("empty cohort differs from a nonempty cohort with no revenue", () => {
  const r = calculateObservedLtv(input({ members: [], entries: [] }));
  assert.equal(r.status, "empty");
  assert.equal(r.observedLtv, null);
  assert.equal(r.netRevenueMinor, "0");
  assert.deepEqual(calculateObservedLtv(input({ entries: [] })).observedLtv,
    { numeratorMinor: "0", denominator: 2 });
});
test("duplicate events and members cannot double count", () => {
  assert.throws(() => calculateObservedLtv(input({ entries: [fee, fee] })), /duplicate/);
  const a = { id: "a", acquiredOn: "2026-10-02" };
  assert.throws(() => calculateObservedLtv(input({ members: [a, a] })), /duplicate/);
});
test("reject missing originals, over-refunds and cross-customer refunds", () => {
  assert.throws(() => calculateObservedLtv(input({ entries: [refund] })), /missing original/);
  assert.throws(() => calculateObservedLtv(input({ entries: [fee, refund, { ...refund, id: "r2", minor: "90000" }] })), /exceeds/);
  assert.throws(() => calculateObservedLtv(input({ entries: [fee, { ...refund, customerId: "b" }] })), /scope/);
});
test("reject currency mixing, unrelated customers, and entries outside observation", () => {
  for (const patch of [{ currency: "EUR" }, { customerId: "outside" }, { recognizedOn: "2026-12-01" },
    { recognizedOn: "2026-10-01" }]) {
    assert.throws(() => calculateObservedLtv(input({ entries: [{ ...fee, ...patch }] })), /out-of-scope/);
  }
});
test("integer arithmetic remains exact beyond safe JS number range", () => {
  const r = calculateObservedLtv(input({ entries: [{ ...fee, minor: "999999999999999999" }] }));
  assert.equal(r.netRevenueMinor, "999999999999999999");
  assert.throws(() => calculateObservedLtv(input({ entries: [{ ...fee, minor: "1.5" }] })), /minor units/);
});
test("reject impossible dates, incomplete observation window and unknown entry kind", () => {
  assert.throws(() => calculateObservedLtv(input({ cohortStart: "2026-02-30" })), /date/);
  assert.throws(() => calculateObservedLtv(input({ observedThrough: "2026-10-31" })), /cohort/);
  assert.throws(() => calculateObservedLtv(input({ entries: [{ ...fee, kind: "pass_through" as LtvEntry["kind"] }] })), /kind/);
});
