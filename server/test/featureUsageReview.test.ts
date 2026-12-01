import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewFeatureUsage, type FeatureUsageEvidence } from "../src/domain/featureUsageReview.js";

const policy = { minEligibleSessions: 100, lowUsageBasisPoints: 200 };
function evidence(): FeatureUsageEvidence {
  return {
    feature: "repair.history", role: "client", criticality: "ordinary", comparable: true,
    current: { start: "2026-11-01", end: "2026-12-01", coverage: "complete", eligibleSessions: 200, usedSessions: 3 },
    reference: { start: "2025-11-01", end: "2025-12-01", coverage: "complete", eligibleSessions: 300, usedSessions: 6 },
  };
}
const review = (e: FeatureUsageEvidence) => reviewFeatureUsage([e], policy)[0]!;
test("persistent low eligible-session usage is advisory, exact rates", () => {
  assert.deepEqual(review(evidence()), { feature: "repair.history", role: "client", reason: "review_candidate", currentBasisPoints: 150, referenceBasisPoints: 200 });
});
test("critical and unknown-criticality features are protected even with zero use", () => {
  for (const criticality of ["critical", "unknown"] as const) {
    const e = evidence(); e.criticality = criticality; e.current.usedSessions = 0;
    const r = review(e);
    assert.equal(r.reason, criticality === "critical" ? "protected" : "unknown_criticality");
    assert.equal(r.currentBasisPoints, null);
  }
});
test("missing and partial coverage, including a known zero, is not low usage", () => {
  const e = evidence(); e.current.coverage = "partial"; e.current.usedSessions = 0;
  assert.equal(review(e).reason, "incomplete_coverage");
  e.current.coverage = "unknown"; e.current.eligibleSessions = null; e.current.usedSessions = null;
  assert.equal(review(e).currentBasisPoints, null);
});
test("small samples and unavailable features suppress rates", () => {
  const e = evidence(); e.current.eligibleSessions = 0; e.current.usedSessions = 0;
  assert.equal(review(e).reason, "insufficient_sample");
  e.current.eligibleSessions = 99;
  assert.equal(review(e).referenceBasisPoints, null);
});
test("explicit comparability, equal duration and disjoint windows required", () => {
  const e = evidence(); e.comparable = false;
  assert.equal(review(e).reason, "not_comparable");
  e.comparable = true; e.reference.end = "2025-11-30";
  assert.equal(review(e).reason, "not_comparable");
  e.reference = { ...e.current };
  assert.equal(review(e).reason, "not_comparable");
});
test("a recent decline is separate from persistent low use; exact threshold comparison", () => {
  const e = evidence(); e.reference.usedSessions = 12;
  assert.equal(review(e).reason, "seasonal_or_recent_change");
  e.current.eligibleSessions = 10001; e.current.usedSessions = 201;
  // 200.9799... bps is above the threshold even if display rounds down.
  assert.equal(review(e).reason, "not_low");
});
test("scope duplicates rejected, distinct roles remain separate", () => {
  const e = evidence();
  assert.throws(() => reviewFeatureUsage([e, e], policy), /duplicate/);
  const rows = reviewFeatureUsage([e, { ...e, role: "master" }], policy);
  assert.equal(rows.length, 2);
});
test("reject malformed counts, impossible dates and invalid policy", () => {
  const e = evidence(); e.current.usedSessions = 201;
  assert.throws(() => review(e), /invalid usage window/);
  e.current.usedSessions = 3; e.current.start = "2026-02-30";
  assert.throws(() => review(e), /invalid UTC date/);
  assert.throws(() => reviewFeatureUsage([evidence()], { ...policy, minEligibleSessions: 0 }), /invalid review policy/);
});
