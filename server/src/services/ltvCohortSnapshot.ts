import { createHash } from "node:crypto";
import { calculateObservedLtv, type AcquiredCustomer, type LtvEntry,
  type EvidenceCoverage, type ObservedLtv } from "../domain/customerLifetimeValue.ts";

export interface LtvCohortScope {
  scopeId: string; // server-selected population/organization and attribution slice
  cohortStart: string;
  cohortEnd: string;
  observedThrough: string;
  currency: string;
  methodologyRevision: string;
  releaseId: string;
}
export interface LtvStreamManifest {
  sourceId: string;
  revision: string;
  coverage: EvidenceCoverage;
  count: number;
  digest: string;
}
export interface LtvSnapshotManifest extends LtvCohortScope {
  membership: LtvStreamManifest;
  revenue: LtvStreamManifest;
  costs: LtvStreamManifest;
}
export interface LtvSnapshotApproval {
  // Independent, pre-existing approval, not generated from the rows being read.
  current(scope: Readonly<LtvCohortScope>): Promise<LtvSnapshotManifest | null>;
}
export interface LtvSnapshotSource {
  // Must use the exact immutable release; never reconstruct from mutable live rows.
  members(scope: Readonly<LtvCohortScope>, manifest: Readonly<LtvStreamManifest>): Promise<readonly AcquiredCustomer[]>;
  entries(scope: Readonly<LtvCohortScope>, kind: "revenue" | "costs",
    manifest: Readonly<LtvStreamManifest>): Promise<readonly LtvEntry[]>;
}
type Stream = "membership" | "revenue" | "costs";
export type LtvSnapshotResult = { status: "calculated"; report: ObservedLtv } |
  { status: "unavailable"; reason: "approval_missing" | "snapshot_mismatch" | "approval_changed" };
const key = (v: string) => typeof v === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(v);
function date(v: string): boolean {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const n = Date.parse(v + "T00:00:00.000Z");
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === v;
}
function scopeTuple(s: LtvCohortScope) {
  if (!key(s.scopeId) || !key(s.methodologyRevision) || !key(s.releaseId) ||
      !date(s.cohortStart) || !date(s.cohortEnd) || !date(s.observedThrough) ||
      s.cohortStart >= s.cohortEnd || s.observedThrough < s.cohortEnd ||
      typeof s.currency !== "string" || !/^[A-Z]{3}$/.test(s.currency)) throw new Error("invalid LTV scope");
  return [s.scopeId,s.cohortStart,s.cohortEnd,s.observedThrough,s.currency,s.methodologyRevision,s.releaseId];
}
function streamTuple(m: LtvStreamManifest, stream: Stream) {
  if (!m || !key(m.sourceId) || !key(m.revision) ||
      !["complete","partial","unknown"].includes(m.coverage) ||
      !Number.isSafeInteger(m.count) || m.count < 0 ||
      m.count > (stream === "membership" ? 100000 : 1000000) ||
      typeof m.digest !== "string" || !/^[0-9a-f]{64}$/.test(m.digest)) throw new Error("invalid LTV manifest");
  return [m.sourceId,m.revision,m.coverage,m.count,m.digest];
}
function manifestFingerprint(m: LtvSnapshotManifest, scope: LtvCohortScope): string {
  const identity = scopeTuple(m);
  if (JSON.stringify(identity) !== JSON.stringify(scopeTuple(scope))) throw new Error("wrong LTV release");
  return JSON.stringify([identity,streamTuple(m.membership,"membership"),
    streamTuple(m.revenue,"revenue"),streamTuple(m.costs,"costs")]);
}
function copyManifest(m: LtvSnapshotManifest): LtvSnapshotManifest {
  return {...m,membership:{...m.membership},revenue:{...m.revenue},costs:{...m.costs}};
}
function memberRows(rows: readonly AcquiredCustomer[]): AcquiredCustomer[] {
  return rows.map(r => {
    if (!r || !key(r.id) || !date(r.acquiredOn)) throw new Error("invalid member row");
    return {id:r.id,acquiredOn:r.acquiredOn};
  });
}
function entryRows(rows: readonly LtvEntry[], stream: "revenue" | "costs"): LtvEntry[] {
  return rows.map(r => {
    if (!r || !key(r.id) || !key(r.customerId) || !date(r.recognizedOn) ||
        typeof r.currency !== "string" || !/^[A-Z]{3}$/.test(r.currency) ||
        typeof r.minor !== "string" || !/^[1-9][0-9]{0,17}$/.test(r.minor) ||
        (stream === "costs" ? r.kind !== "attributable_cost" :
          r.kind !== "platform_fee" && r.kind !== "fee_refund") ||
        (r.kind === "fee_refund" ? !key(r.originalFeeId ?? "") : r.originalFeeId !== undefined)) {
      throw new Error("invalid financial row");
    }
    return {id:r.id,customerId:r.customerId,currency:r.currency,recognizedOn:r.recognizedOn,
      kind:r.kind,minor:r.minor,...(r.originalFeeId === undefined ? {} : {originalFeeId:r.originalFeeId})};
  });
}
function assertOrdered(rows: readonly {id:string}[]) {
  for (let i=1;i<rows.length;i++) if (rows[i-1].id >= rows[i].id) throw new Error("unordered or duplicate snapshot rows");
}
/** Canonical commitment for independent publisher/approver. No implicit sorting:
 * strictly increasing ASCII IDs prevent ambiguous paging or duplicate rows.
 * Length-framed JSON tuples have unambiguous boundaries.
 */
export function ltvStreamDigest(scope: LtvCohortScope, stream: Stream,
  manifest: Omit<LtvStreamManifest,"digest">, rows: readonly (AcquiredCustomer | LtvEntry)[]): string {
  streamTuple({...manifest,digest:"0".repeat(64)},stream);
  if (!Array.isArray(rows) || rows.length !== manifest.count) throw new Error("wrong snapshot row count");
  const checked = stream === "membership" ? memberRows(rows as readonly AcquiredCustomer[]) :
    entryRows(rows as readonly LtvEntry[],stream);
  assertOrdered(checked);
  const h = createHash("sha256");
  h.update(JSON.stringify(["ltv-stream-v1",scopeTuple(scope),stream,
    manifest.sourceId,manifest.revision,manifest.coverage,manifest.count])+"\n");
  for (const r of checked) h.update(JSON.stringify("acquiredOn" in r ? [r.id,r.acquiredOn] :
    [r.id,r.customerId,r.currency,r.recognizedOn,r.kind,r.minor,r.originalFeeId??null])+"\n");
  return h.digest("hex");
}
export async function readLtvCohortSnapshot(
  scope: LtvCohortScope, approval: LtvSnapshotApproval, source: LtvSnapshotSource,
): Promise<LtvSnapshotResult> {
  const fixed = Object.freeze({...scope});
  scopeTuple(fixed);
  const initial = await approval.current(fixed);
  if (!initial) return {status:"unavailable",reason:"approval_missing"};
  const m = copyManifest(initial);
  let fingerprint: string;
  try {
    fingerprint = manifestFingerprint(m,fixed);
    if (m.revenue.count + m.costs.count > 1000000) throw new Error("too many financial rows");
  } catch { return {status:"unavailable",reason:"snapshot_mismatch"}; }
  // Detach each validated stream before awaiting the next source read.
  let members: AcquiredCustomer[], revenue: LtvEntry[], costs: LtvEntry[];
  try {
    const rawMembers = await source.members(fixed,Object.freeze({...m.membership}));
    if (ltvStreamDigest(fixed,"membership",m.membership,rawMembers) !== m.membership.digest) throw new Error("member mismatch");
    members = memberRows(rawMembers);
    const rawRevenue = await source.entries(fixed,"revenue",Object.freeze({...m.revenue}));
    if (ltvStreamDigest(fixed,"revenue",m.revenue,rawRevenue) !== m.revenue.digest) throw new Error("revenue mismatch");
    revenue = entryRows(rawRevenue,"revenue");
    const rawCosts = await source.entries(fixed,"costs",Object.freeze({...m.costs}));
    if (ltvStreamDigest(fixed,"costs",m.costs,rawCosts) !== m.costs.digest) throw new Error("cost mismatch");
    costs = entryRows(rawCosts,"costs");
  } catch { return {status:"unavailable",reason:"snapshot_mismatch"}; }
  let report: ObservedLtv;
  try {
    report = calculateObservedLtv({cohortStart:fixed.cohortStart,cohortEnd:fixed.cohortEnd,
      observedThrough:fixed.observedThrough,currency:fixed.currency,members,entries:[...revenue,...costs],
      membershipCoverage:m.membership.coverage,revenueCoverage:m.revenue.coverage,costCoverage:m.costs.coverage});
  } catch { return {status:"unavailable",reason:"snapshot_mismatch"}; }
  const final = await approval.current(fixed);
  try {
    if (!final || manifestFingerprint(final,fixed) !== fingerprint) return {status:"unavailable",reason:"approval_changed"};
  } catch { return {status:"unavailable",reason:"approval_changed"}; }
  return {status:"calculated",report};
}
