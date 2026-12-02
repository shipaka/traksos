import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewRegionalAdvertising, type Evidence, type ReviewScope } from "../src/domain/regionalAdvertisingReview.js";

const scope: ReviewScope = { regionId: "region-a", service: "road", from: "2026-11-01T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" };
const policy = { minOrders: 20, minFailed: 5, minSlots: 10, minSpendKopecks: 10000, minFailureBps: 2500, minUncoveredBps: 3000 };
const evidence = <T>(value: T): Evidence<T> => ({ scope, complete: true, value });
const spend = evidence({ confirmedKopecks: 10000, unattributedKopecks: 0 });
const demand = evidence({ orders: 20, failedNoProvider: 5, attributedConversions: 12, unknownAttribution: 0 });
const availability = evidence({ observedSlots: 10, slotsWithoutEligibleProvider: 3 });

test("joint signal at exact inclusive thresholds is advisory only", () => {
  const result = reviewRegionalAdvertising(scope, policy, spend, demand, availability);
  assert.equal(result.status, "review_spend_and_coverage");
});
test("adequate observed supply does not create joint signal", () => {
  assert.equal(reviewRegionalAdvertising(scope, policy, spend, demand,
    evidence({ observedSlots: 10, slotsWithoutEligibleProvider: 2 })).status, "no_joint_signal");
});
test("no observed supply data is not zero available providers", () => {
  assert.deepEqual(reviewRegionalAdvertising(scope, policy, spend, demand),
    { status: "insufficient_evidence", reasons: ["availability_incomplete_or_unmatched"] });
});
test("cannot join different region, service or period", () => {
  for (const mismatch of [{ regionId: "region-b" }, { service: "tow" }, { to: "2026-12-02T00:00:00.000Z" }]) {
    assert.equal(reviewRegionalAdvertising(scope, policy, spend, demand,
      { ...availability, scope: { ...scope, ...mismatch } }).status, "insufficient_evidence");
  }
});
test("unknown attribution and low sample suppress even strong signal", () => {
  assert.equal(reviewRegionalAdvertising(scope, policy, evidence({ ...spend.value, unattributedKopecks: 1 }), demand, availability).status, "insufficient_evidence");
  assert.equal(reviewRegionalAdvertising(scope, policy, spend, evidence({ ...demand.value, unknownAttribution: 1 }), availability).status, "insufficient_evidence");
  assert.equal(reviewRegionalAdvertising(scope, { ...policy, minOrders: 21 }, spend, demand, availability).status, "insufficient_evidence");
});
test("invalid observations and partial sources fail closed", () => {
  assert.equal(reviewRegionalAdvertising(scope, policy, spend, evidence({ ...demand.value, failedNoProvider: 21 }), availability).status, "insufficient_evidence");
  assert.equal(reviewRegionalAdvertising(scope, policy, { ...spend, complete: false }, demand, availability).status, "insufficient_evidence");
  assert.equal(reviewRegionalAdvertising(scope, policy, evidence({ confirmedKopecks: 0.1, unattributedKopecks: 0 }), demand, availability).status, "insufficient_evidence");
});
test("zero spend with adequate coverage is not a joint signal", () => {
  assert.equal(reviewRegionalAdvertising(scope, policy, evidence({ confirmedKopecks: 0, unattributedKopecks: 0 }), demand, availability).status, "no_joint_signal");
});
