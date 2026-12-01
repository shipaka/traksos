// Internal advisory only: canonical providers must establish matched scope and coverage.
export type ReviewScope = { regionId: string; from: string; to: string; service: string };
export type Evidence<T> = { scope: ReviewScope; complete: boolean; value: T };
export type Spend = { confirmedKopecks: number; unattributedKopecks: number };
export type Demand = { orders: number; failedNoProvider: number; attributedConversions: number; unknownAttribution: number };
export type Availability = { observedSlots: number; slotsWithoutEligibleProvider: number };
export type RegionalReviewPolicy = { minOrders: number; minFailed: number; minSlots: number; minSpendKopecks: number; minFailureBps: number; minUncoveredBps: number };
export type ReviewResult =
  | { status: "insufficient_evidence"; reasons: string[] }
  | { status: "review_spend_and_coverage" | "no_joint_signal"; spendKopecks: number; demand: Demand; availability: Availability };

const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;
const date = (v: string) => {
  const ms = Date.parse(v);
  return Number.isFinite(ms) && new Date(ms).toISOString() === v ? ms : NaN;
};
const validScope = (s: ReviewScope) =>
  Boolean(s.regionId && s.service && s.regionId !== "unknown" && s.service !== "unknown" &&
    date(s.from) < date(s.to));
const same = (a: ReviewScope, b: ReviewScope) => a.regionId === b.regionId &&
  a.service === b.service && a.from === b.from && a.to === b.to;

export function reviewRegionalAdvertising(
  scope: ReviewScope, policy: RegionalReviewPolicy,
  spend?: Evidence<Spend>, demand?: Evidence<Demand>, availability?: Evidence<Availability>,
): ReviewResult {
  const missing = (reasons: string[]): ReviewResult => ({ status: "insufficient_evidence", reasons });
  if (!validScope(scope)) return missing(["invalid_scope"]);
  const thresholds = [policy.minOrders, policy.minFailed, policy.minSlots, policy.minSpendKopecks,
    policy.minFailureBps, policy.minUncoveredBps];
  if (!thresholds.every(n => safe(n) && n > 0) || policy.minFailureBps > 10000 ||
      policy.minUncoveredBps > 10000) return missing(["invalid_policy"]);
  const reasons: string[] = [];
  if (!spend?.complete || !same(scope, spend.scope)) reasons.push("spend_incomplete_or_unmatched");
  if (!demand?.complete || !same(scope, demand.scope)) reasons.push("demand_incomplete_or_unmatched");
  if (!availability?.complete || !same(scope, availability.scope)) reasons.push("availability_incomplete_or_unmatched");
  if (reasons.length || !spend || !demand || !availability) return missing(reasons);
  const s = spend.value, d = demand.value, a = availability.value;
  if (![s.confirmedKopecks, s.unattributedKopecks, d.orders, d.failedNoProvider,
    d.attributedConversions, d.unknownAttribution, a.observedSlots, a.slotsWithoutEligibleProvider].every(safe) ||
    d.failedNoProvider > d.orders || d.attributedConversions > d.orders ||
    d.unknownAttribution > d.orders - d.attributedConversions ||
    a.slotsWithoutEligibleProvider > a.observedSlots) return missing(["invalid_observation"]);
  // Do not distribute unknown spend or conversion geography across known regions.
  if (s.unattributedKopecks > 0 || d.unknownAttribution > 0) reasons.push("unknown_attribution");
  if (d.orders < policy.minOrders) reasons.push("small_demand_sample");
  if (a.observedSlots < policy.minSlots) reasons.push("small_availability_sample");
  if (reasons.length) return missing(reasons);
  // Exact integer ratios avoid overflow and rounding at policy boundaries.
  const reaches = (num: number, den: number, bps: number) =>
    BigInt(num) * 10000n >= BigInt(den) * BigInt(bps);
  const signal = s.confirmedKopecks >= policy.minSpendKopecks &&
    d.failedNoProvider >= policy.minFailed &&
    reaches(d.failedNoProvider, d.orders, policy.minFailureBps) &&
    reaches(a.slotsWithoutEligibleProvider, a.observedSlots, policy.minUncoveredBps);
  return { status: signal ? "review_spend_and_coverage" : "no_joint_signal",
    spendKopecks: s.confirmedKopecks, demand: { ...d }, availability: { ...a } };
}
