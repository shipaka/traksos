/**
 * P11-20: internal UX review candidates only. Trusted aggregate input, not a
 * public disclosure contract. Neither raw events nor identities enter here.
 */
export interface UsageWindow {
  start: string; // inclusive UTC date
  end: string; // exclusive UTC date
  coverage: "complete" | "partial" | "unknown";
  // Unique sessions in which this exact feature was available to this role.
  eligibleSessions: number | null;
  // Unique eligible sessions with a verified feature use (not click count).
  usedSessions: number | null;
}
export interface FeatureUsageEvidence {
  feature: string;
  role: string;
  criticality: "critical" | "ordinary" | "unknown";
  // Trusted source must establish comparable season, cohort, availability
  // semantics and instrumentation version; a date match alone is insufficient.
  comparable: boolean;
  current: UsageWindow;
  reference: UsageWindow;
}
export interface ReviewPolicy {
  minEligibleSessions: number;
  lowUsageBasisPoints: number;
}
export type ReviewReason = "protected" | "unknown_criticality" |
  "incomplete_coverage" | "not_comparable" | "insufficient_sample" |
  "seasonal_or_recent_change" | "review_candidate" | "not_low";
export interface FeatureUsageReview {
  feature: string;
  role: string;
  reason: ReviewReason;
  // Suppress both rates for incomplete, noncomparable or small samples.
  currentBasisPoints: number | null;
  referenceBasisPoints: number | null;
}
function date(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("invalid UTC date");
  const parsed = Date.parse(value + "T00:00:00.000Z");
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) {
    throw new Error("invalid UTC date");
  }
  return parsed;
}
function count(value: number | null): boolean {
  return value === null || (Number.isSafeInteger(value) && value >= 0);
}
function validateWindow(w: UsageWindow): number {
  const duration = date(w.end) - date(w.start);
  if (duration <= 0 || duration > 366 * 86400000 ||
      !["complete", "partial", "unknown"].includes(w.coverage) ||
      !count(w.eligibleSessions) || !count(w.usedSessions) ||
      (w.coverage === "complete" && (w.eligibleSessions === null || w.usedSessions === null)) ||
      (w.eligibleSessions !== null && w.usedSessions !== null && w.usedSessions > w.eligibleSessions)) {
    throw new Error("invalid usage window");
  }
  return duration;
}
function bps(used: number, eligible: number): number {
  return Number(BigInt(used) * 10000n / BigInt(eligible));
}
function atOrBelow(used: number, eligible: number, threshold: number): boolean {
  return BigInt(used) * 10000n <= BigInt(eligible) * BigInt(threshold);
}
export function reviewFeatureUsage(
  evidence: readonly FeatureUsageEvidence[], policy: ReviewPolicy,
): FeatureUsageReview[] {
  if (!Number.isSafeInteger(policy.minEligibleSessions) || policy.minEligibleSessions < 5 ||
      !Number.isInteger(policy.lowUsageBasisPoints) || policy.lowUsageBasisPoints < 0 ||
      policy.lowUsageBasisPoints > 10000 || evidence.length > 2000) {
    throw new Error("invalid review policy or input size");
  }
  const seen = new Set<string>();
  return evidence.map(e => {
    if (!/^[a-zA-Z0-9_.:-]{1,80}$/.test(e.feature) || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(e.role) ||
        !["critical", "ordinary", "unknown"].includes(e.criticality) || typeof e.comparable !== "boolean") {
      throw new Error("invalid feature scope");
    }
    const key = JSON.stringify([e.feature, e.role]);
    if (seen.has(key)) throw new Error("duplicate feature and role");
    seen.add(key);
    const currentDuration = validateWindow(e.current);
    const referenceDuration = validateWindow(e.reference);
    const output = (reason: ReviewReason, currentBasisPoints: number | null = null,
      referenceBasisPoints: number | null = null): FeatureUsageReview =>
      ({ feature: e.feature, role: e.role, reason, currentBasisPoints, referenceBasisPoints });

    if (e.criticality === "critical") return output("protected");
    if (e.criticality === "unknown") return output("unknown_criticality");
    if (e.current.coverage !== "complete" || e.reference.coverage !== "complete") {
      return output("incomplete_coverage");
    }
    if (!e.comparable || currentDuration !== referenceDuration ||
        date(e.reference.end) > date(e.current.start)) return output("not_comparable");
    const a = e.current.eligibleSessions, b = e.reference.eligibleSessions;
    const u = e.current.usedSessions, v = e.reference.usedSessions;
    if (a === null || b === null || u === null || v === null) return output("incomplete_coverage");
    if (a < policy.minEligibleSessions || b < policy.minEligibleSessions) return output("insufficient_sample");

    const current = bps(u, a), reference = bps(v, b);
    if (!atOrBelow(u, a, policy.lowUsageBasisPoints)) return output("not_low", current, reference);
    if (!atOrBelow(v, b, policy.lowUsageBasisPoints)) {
      return output("seasonal_or_recent_change", current, reference);
    }
    return output("review_candidate", current, reference);
  });
}
