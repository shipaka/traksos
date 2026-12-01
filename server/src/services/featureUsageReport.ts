import { createHash } from 'node:crypto';
import { reviewFeatureUsage, type FeatureUsageEvidence, type ReviewPolicy, type UsageWindow } from '../domain/featureUsageReview.ts';

type Scope = Pick<FeatureUsageEvidence, 'feature' | 'role' | 'criticality'>;
type Dates = Pick<UsageWindow, 'start' | 'end'>;
type Recommendation = 'review_candidate' | 'seasonal_or_recent_change' | 'not_low';
export interface FeatureReviewPlan {
  releaseId: string;
  registryRevision: string;
  methodologyRevision: string;
  current: Dates;
  reference: Dates;
  scopes: readonly Scope[];
  policy: ReviewPolicy;
  minimumCell: number;
}
export interface FeatureReviewSnapshot {
  releaseId: string;
  registryRevision: string;
  methodologyRevision: string;
  // Canonical source must attest closed, frozen aggregates and cohort comparability.
  frozen: boolean;
  rows: readonly FeatureUsageEvidence[];
}
export interface FeatureReviewReport {
  methodology: 'feature-review-v1';
  releaseId: string;
  current: Dates;
  reference: Dates;
  status: 'visible_groups' | 'no_visible_groups';
  rows: { feature: string; role: string; recommendation: Recommendation }[];
}
export interface FeatureReviewProvider {
  // Read only the single server-selected immutable release, not user filters.
  readPublished(): Promise<{ plan: FeatureReviewPlan; snapshot: FeatureReviewSnapshot } | null>;
  // Must enforce a durable shared budget before any source read.
  reserveRead(actorId: string): Promise<boolean>;
  // Atomically authorize EXACT disclosure across all overlapping releases,
  // cohorts and other reports. Repeated reads must not create variants.
  authorizeDisclosure(input: { releaseId: string; digest: string }): Promise<boolean>;
}
const key = (feature: string, role: string) => JSON.stringify([feature, role]);
const id = (v: string) => typeof v === 'string' && /^[a-zA-Z0-9_.:-]{1,80}$/.test(v);
function utcDate(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('invalid report date');
  const ms = Date.parse(value + 'T00:00:00.000Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) throw new Error('invalid report date');
  return ms;
}
function datesMatch(w: Dates, p: Dates) { return w.start === p.start && w.end === p.end; }
function privateEnough(w: UsageWindow, min: number): boolean {
  return w.coverage === 'complete' && w.eligibleSessions !== null && w.usedSessions !== null &&
    w.usedSessions >= min && w.eligibleSessions - w.usedSessions >= min;
}
function isRecommendation(value: string): value is Recommendation {
  return value === 'review_candidate' || value === 'seasonal_or_recent_change' || value === 'not_low';
}
export function projectFeatureReview(plan: FeatureReviewPlan, snapshot: FeatureReviewSnapshot, now: Date): FeatureReviewReport {
  const start = utcDate(plan.current.start), end = utcDate(plan.current.end);
  const refStart = utcDate(plan.reference.start), refEnd = utcDate(plan.reference.end);
  if (!id(plan.releaseId) || !id(plan.registryRevision) || !id(plan.methodologyRevision) ||
      !Number.isFinite(now.getTime()) || end > now.getTime() || start >= end || refStart >= refEnd ||
      refEnd > start || end - start !== refEnd - refStart || end - start > 366 * 86400000 ||
      !Number.isSafeInteger(plan.minimumCell) || plan.minimumCell < 5 ||
      plan.scopes.length > 2000 || snapshot.rows.length > 2000 ||
      !snapshot.frozen || snapshot.releaseId !== plan.releaseId ||
      snapshot.registryRevision !== plan.registryRevision ||
      snapshot.methodologyRevision !== plan.methodologyRevision) throw new Error('invalid feature review release');
  const scopes = new Map<string, Scope>();
  for (const scope of plan.scopes) {
    const k = key(scope.feature, scope.role);
    if (!id(scope.feature) || !id(scope.role) || scopes.has(k) ||
        !['ordinary', 'critical', 'unknown'].includes(scope.criticality)) throw new Error('invalid registry scope');
    scopes.set(k, scope);
  }
  const supplied = new Map<string, FeatureUsageEvidence>();
  for (const row of snapshot.rows) {
    const k = key(row.feature, row.role), scope = scopes.get(k);
    if (!scope || supplied.has(k) || scope.criticality !== row.criticality ||
        !datesMatch(row.current, plan.current) || !datesMatch(row.reference, plan.reference)) {
      throw new Error('feature evidence scope mismatch');
    }
    supplied.set(k, row);
  }
  // Missing evidence is explicitly unknown internally, not a measured zero.
  const unknown = (period: Dates): UsageWindow => ({ ...period, coverage: 'unknown', eligibleSessions: null, usedSessions: null });
  const evidence = [...scopes].map(([k, scope]) => supplied.get(k) ?? {
    ...scope, comparable: false, current: unknown(plan.current), reference: unknown(plan.reference),
  });
  const decisions = reviewFeatureUsage(evidence, plan.policy);
  const rows: FeatureReviewReport['rows'] = [];
  for (const result of decisions) {
    const source = supplied.get(key(result.feature, result.role));
    if (source && isRecommendation(result.reason) &&
        privateEnough(source.current, plan.minimumCell) && privateEnough(source.reference, plan.minimumCell)) {
      rows.push({ feature: result.feature, role: result.role, recommendation: result.reason });
    }
  }
  rows.sort((a, b) => { const x = key(a.feature, a.role), y = key(b.feature, b.role); return x < y ? -1 : x > y ? 1 : 0; });
  return { methodology: 'feature-review-v1', releaseId: plan.releaseId,
    current: { start: plan.current.start, end: plan.current.end },
    reference: { start: plan.reference.start, end: plan.reference.end },
    status: rows.length ? 'visible_groups' : 'no_visible_groups', rows };
}
export type FeatureReviewRead = { status: 'denied' | 'unavailable' | 'limited' } | { status: 'ok'; report: FeatureReviewReport };
export async function readFeatureReview(provider: FeatureReviewProvider, actorId: string,
  liveAuthorized: () => Promise<boolean>, now: () => Date = () => new Date()): Promise<FeatureReviewRead> {
  if (!actorId || await liveAuthorized() !== true) return { status: 'denied' };
  if (await provider.reserveRead(actorId) !== true) return { status: 'limited' };
  const release = await provider.readPublished();
  if (await liveAuthorized() !== true) return { status: 'denied' };
  if (!release) return { status: 'unavailable' };
  const report = projectFeatureReview(release.plan, release.snapshot, now());
  const digest = createHash('sha256').update(JSON.stringify(report)).digest('hex');
  if (await provider.authorizeDisclosure({ releaseId: report.releaseId, digest }) !== true) return { status: 'unavailable' };
  if (await liveAuthorized() !== true) return { status: 'denied' };
  return { status: 'ok', report };
}
