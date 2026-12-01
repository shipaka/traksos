/** P9-13: internal, read-only projection of an authorized installation cohort.
 * Inputs must come from an authoritative source, never an untrusted request body.
 * No inferred compatibility, diagnosis, warranty entitlement or vendor rating.
 */
export type FailureMetric = 'days' | 'km';
export type FailureCause = 'manufacturing' | 'installation' | 'operation' | 'external' | 'other';
export interface PartIdentity {
  manufacturerId: string;
  articleId: string;
  variantId: string;
}
export interface FailureCohortPolicy {
  part: PartIdentity;
  metric: FailureMetric;
  threshold: number;
  installedFrom: string;
  installedBefore: string;
  asOf: string;
}
export interface InstallationObservation {
  installationId: string;
  part: PartIdentity;
  installedOn: string;
  installationConfirmed: boolean;
  installedKm?: number | null;
  observation?: {
    kind: 'failure' | 'functioning';
    confirmed: boolean;
    on: string;
    km?: number | null;
    cause?: FailureCause | null;
    causeConfirmed?: boolean;
  } | null;
}
const CAUSES: readonly FailureCause[] = ['manufacturing','installation','operation','external','other'];
const MAX_ROWS = 100_000;
const identifier = (s: unknown): s is string =>
  typeof s === 'string' && s.length > 0 && s.length <= 160 && s === s.trim() && !/[\x00-\x1f\x7f]/.test(s);
const validPart = (p: PartIdentity) => p && [p.manufacturerId,p.articleId,p.variantId].every(identifier);
const equalPart = (a: PartIdentity,b: PartIdentity) =>
  a.manufacturerId===b.manufacturerId && a.articleId===b.articleId && a.variantId===b.variantId;
const day = (s: unknown): number | null => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(s+'T00:00:00.000Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0,10)===s ? t/86_400_000 : null;
};
const distance = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n>=0;
export function partFailureCohort(policy: FailureCohortPolicy, rows: readonly InstallationObservation[]) {
  const from=day(policy.installedFrom), before=day(policy.installedBefore), asOf=day(policy.asOf);
  if (!validPart(policy.part) || !['days','km'].includes(policy.metric) ||
      !Number.isSafeInteger(policy.threshold) || policy.threshold<=0 ||
      from===null || before===null || asOf===null || from>=before || before>asOf+1)
    throw new Error('invalid_failure_cohort_policy');
  if (!Array.isArray(rows) || rows.length>MAX_ROWS) throw new Error('invalid_failure_cohort_size');
  const seen=new Set<string>();
  const causes: Record<FailureCause|'unknown',number> = {
    manufacturing:0,installation:0,operation:0,external:0,other:0,unknown:0
  };
  const counts={confirmedInstallations:0,earlyFailure:0,reachedThreshold:0,
    pendingFollowup:0,unknownOutcome:0,excludedUnconfirmed:0};
  for (const row of rows) {
    if (!row || !identifier(row.installationId) || !validPart(row.part)) throw new Error('invalid_installation_identity');
    if (!equalPart(row.part,policy.part)) continue;
    const start=day(row.installedOn);
    if (start===null) throw new Error('invalid_installation_date');
    if (start<from || start>=before) continue;
    if (seen.has(row.installationId)) throw new Error('duplicate_installation');
    seen.add(row.installationId);
    if (row.installationConfirmed!==true) { counts.excludedUnconfirmed++; continue; }
    counts.confirmedInstallations++;
    const o=row.observation;
    const end=day(o?.on);
    if (!o || o.confirmed!==true || !['failure','functioning'].includes(o.kind) ||
        end===null || end<start || end>asOf) { counts.unknownOutcome++; continue; }
    let exposure: number;
    if (policy.metric==='days') exposure=end-start;
    else {
      if (!distance(row.installedKm) || !distance(o.km) || o.km<row.installedKm) {
        counts.unknownOutcome++; continue;
      }
      exposure=o.km-row.installedKm;
    }
    if (exposure>=policy.threshold) { counts.reachedThreshold++; continue; }
    if (o.kind==='functioning') { counts.pendingFollowup++; continue; }
    counts.earlyFailure++;
    const cause=o.causeConfirmed===true && o.cause && CAUSES.includes(o.cause) ? o.cause : 'unknown';
    causes[cause]++;
  }
  return {
    part: {...policy.part}, metric:policy.metric, threshold:policy.threshold,
    installedFrom:policy.installedFrom, installedBefore:policy.installedBefore, asOf:policy.asOf,
    ...counts, earlyFailureCauses:causes,
    /** Bounds over the supplied confirmed cohort, not a population failure rate.
     * Pending/unknown installations may still have failed before the threshold.
     * Null for an empty cohort. Integer numerators avoid rounding or false precision.
     */
    observedBounds:counts.confirmedInstallations ? {
      minimumNumerator:counts.earlyFailure,
      maximumNumerator:counts.earlyFailure+counts.pendingFollowup+counts.unknownOutcome,
      denominator:counts.confirmedInstallations,
    } : null,
  };
}
