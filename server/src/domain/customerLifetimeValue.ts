/** P12-20. Internal observed cohort calculation, not a financial ledger or public DTO.
 * Caller must establish coverage, attribution, recognition and authorization independently.
 * Monetary values are exact integer minor-unit decimal strings in one currency.
 */
export type EvidenceCoverage = "complete" | "partial" | "unknown";
export interface AcquiredCustomer {
  id: string;
  acquiredOn: string;
}
export interface LtvEntry {
  id: string;
  customerId: string;
  currency: string;
  recognizedOn: string;
  kind: "platform_fee" | "fee_refund" | "attributable_cost";
  minor: string;
  originalFeeId?: string;
}
export interface ObservedLtvInput {
  cohortStart: string;
  cohortEnd: string; // exclusive
  observedThrough: string; // inclusive, closed accounting date
  currency: string;
  membershipCoverage: EvidenceCoverage;
  revenueCoverage: EvidenceCoverage;
  costCoverage: EvidenceCoverage;
  members: readonly AcquiredCustomer[];
  entries: readonly LtvEntry[];
}
export interface ObservedLtv {
  currency: string;
  cohortStart: string;
  cohortEnd: string;
  observedThrough: string;
  status: "observed" | "incomplete" | "empty";
  customers: number | null;
  confirmedFeesMinor: string | null;
  confirmedRefundsMinor: string | null;
  netRevenueMinor: string | null;
  // Exact rational average: numerator in minor units, denominator customers.
  observedLtv: { numeratorMinor: string; denominator: number } | null;
  attributableCostsMinor: string | null;
  contributionMinor: string | null;
}
function date(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("invalid date");
  const parsed = Date.parse(value + "T00:00:00.000Z");
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) {
    throw new Error("invalid date");
  }
  return value;
}
function key(value: string): boolean {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);
}
function minor(value: string): bigint {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,17}$/.test(value)) throw new Error("invalid minor units");
  return BigInt(value);
}
export function calculateObservedLtv(input: ObservedLtvInput): ObservedLtv {
  const start = date(input.cohortStart), end = date(input.cohortEnd), through = date(input.observedThrough);
  if (start >= end || through < end || !/^[A-Z]{3}$/.test(input.currency) ||
      ![input.membershipCoverage, input.revenueCoverage, input.costCoverage].every(
        value => ["complete", "partial", "unknown"].includes(value)) ||
      input.members.length > 100000 || input.entries.length > 1000000) {
    throw new Error("invalid cohort or coverage");
  }
  const members = new Map<string, string>();
  for (const member of input.members) {
    const acquired = date(member.acquiredOn);
    if (!key(member.id) || members.has(member.id) || acquired < start || acquired >= end) {
      throw new Error("invalid or duplicate cohort member");
    }
    members.set(member.id, acquired);
  }
  const ids = new Set<string>();
  const fees = new Map<string, { customer: string; date: string; amount: bigint }>();
  const refunds = new Map<string, bigint>();
  let gross = 0n, reversed = 0n, costs = 0n;
  for (const entry of input.entries) {
    const recognized = date(entry.recognizedOn), acquired = members.get(entry.customerId);
    if (!key(entry.id) || ids.has(entry.id) || acquired === undefined || recognized < acquired ||
        recognized > through || entry.currency !== input.currency) {
      throw new Error("invalid, duplicate or out-of-scope entry");
    }
    ids.add(entry.id);
    const amount = minor(entry.minor);
    if (entry.kind === "platform_fee" && entry.originalFeeId === undefined) {
      fees.set(entry.id, { customer: entry.customerId, date: recognized, amount });
      gross += amount;
    } else if (entry.kind === "fee_refund" && entry.originalFeeId !== undefined && key(entry.originalFeeId)) {
      reversed += amount;
    } else if (entry.kind === "attributable_cost" && entry.originalFeeId === undefined) {
      costs += amount;
    } else throw new Error("invalid entry kind or reference");
  }
  // Resolve refund references independent of input order. Under partial revenue
  // coverage the source may omit originals; suppress the entire result instead.
  for (const entry of input.entries) {
    if (entry.kind !== "fee_refund" || entry.originalFeeId === undefined) continue;
    const original = fees.get(entry.originalFeeId);
    if (!original) {
      if (input.revenueCoverage === "complete") throw new Error("missing original fee");
      continue;
    }
    if (original.customer !== entry.customerId || original.date > entry.recognizedOn) {
      throw new Error("refund scope or chronology mismatch");
    }
    const sum = (refunds.get(entry.originalFeeId) ?? 0n) + minor(entry.minor);
    if (sum > original.amount) throw new Error("refund exceeds original fee");
    refunds.set(entry.originalFeeId, sum);
  }
  const result: ObservedLtv = {
    currency: input.currency, cohortStart: start, cohortEnd: end, observedThrough: through,
    status: "incomplete", customers: null, confirmedFeesMinor: null, confirmedRefundsMinor: null,
    netRevenueMinor: null, observedLtv: null, attributableCostsMinor: null, contributionMinor: null,
  };
  if (input.membershipCoverage !== "complete") return result;
  result.customers = members.size;
  if (input.revenueCoverage !== "complete") return result;
  const net = gross - reversed;
  result.status = members.size === 0 ? "empty" : "observed";
  result.confirmedFeesMinor = gross.toString();
  result.confirmedRefundsMinor = reversed.toString();
  result.netRevenueMinor = net.toString();
  if (members.size > 0) result.observedLtv = { numeratorMinor: net.toString(), denominator: members.size };
  if (input.costCoverage === "complete") {
    result.attributableCostsMinor = costs.toString();
    result.contributionMinor = (net - costs).toString();
  }
  return result;
}
