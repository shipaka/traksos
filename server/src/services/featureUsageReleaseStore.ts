import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import { projectFeatureReview, type FeatureReviewPlan, type FeatureReviewSnapshot, type FeatureReviewProvider } from './featureUsageReport.ts';

type Release = { plan: FeatureReviewPlan; snapshot: FeatureReviewSnapshot };
export interface CanonicalFeatureReleaseSource {
  // Read only a frozen canonical #324 release, never fabricate data from
  // guest clicks. No second copy of the underlying aggregates is stored here.
  readFrozen(releaseId: string): Promise<Release | null>;
}
type Approval = { release_id: string; source_sha256: string; report_sha256: string };
const hash = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const digestOk = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const releaseOk = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,80}$/.test(value);
const scopeOrder = (a: { feature: string; role: string }, b: { feature: string; role: string }) => {
  const x = JSON.stringify([a.feature, a.role]), y = JSON.stringify([b.feature, b.role]);
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Exact versioned semantic input commitment; order of independent scopes
 * is not material. Only fields consumed by the reviewed projection enter v1.
 * Changes to this contract require a new version and fresh approval. */
export function featureReleaseCommitments(release: Release, now: Date) {
  const { plan, snapshot } = release;
  if (snapshot.frozen !== true) throw new Error('feature release must be frozen');
  const report = projectFeatureReview(plan, snapshot, now);
  const scope = (r: { feature: string; role: string; criticality: string }) => [r.feature, r.role, r.criticality];
  const dates = (r: { start: string; end: string }) => [r.start, r.end];
  const window = (r: FeatureReviewSnapshot['rows'][number]['current']) =>
    [...dates(r), r.coverage, r.eligibleSessions, r.usedSessions];
  const semantic = [
    'feature-source-v1', plan.releaseId, plan.registryRevision, plan.methodologyRevision,
    dates(plan.current), dates(plan.reference),
    plan.policy.minEligibleSessions, plan.policy.lowUsageBasisPoints, plan.minimumCell,
    [...plan.scopes].sort(scopeOrder).map(scope),
    snapshot.releaseId, snapshot.registryRevision, snapshot.methodologyRevision, snapshot.frozen,
    [...snapshot.rows].sort(scopeOrder).map(r => [...scope(r), r.comparable, window(r.current), window(r.reference)]),
  ];
  return { sourceSha256: hash(JSON.stringify(semantic)), reportSha256: hash(JSON.stringify(report)) };
}
const selectedApprovalSql = `
  select a.release_id, a.source_sha256, a.report_sha256
    from analytics_feature_release_selection s
    join analytics_feature_release_approvals a on a.release_id=s.release_id
    where s.singleton=true and a.approved_at <= clock_timestamp()
      and a.valid_until > clock_timestamp()
      and not exists (select 1 from analytics_feature_release_revocations r where r.release_id=a.release_id)
`;
function validApproval(row: Approval | null): row is Approval {
  return !!row && releaseOk(row.release_id) && digestOk(row.source_sha256) && digestOk(row.report_sha256);
}
export interface AnalyticsReadBudgetPolicy { actorPerMinute: number; globalPerMinute: number }
type BudgetRow = { budget_key: string; minute_epoch: string; used: number };
const globalKey = 'global';
function limitsValid(p: AnalyticsReadBudgetPolicy) {
  return Number.isInteger(p.actorPerMinute) && Number.isInteger(p.globalPerMinute) &&
    p.actorPerMinute >= 1 && p.globalPerMinute >= p.actorPerMinute && p.globalPerMinute <= 10000;
}
function actorKey(actorId: string): string | null {
  // Canonical application UUID; never store the bearer or phone.
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(actorId)
    ? 'actor:' + actorId.toLowerCase() : null;
}
/** Candidate shared admin analytics budget. All report readers must share
 * this namespace, lock and approved configuration for a global guarantee. */
export class AnalyticsAdminReadBudget {
  constructor(private db: Db, private policy: AnalyticsReadBudgetPolicy) {
    if (!limitsValid(policy)) throw new Error('invalid analytics read budget policy');
  }
  async reserve(actorId: string): Promise<boolean> {
    const actor = actorKey(actorId);
    if (!actor || this.db.driver !== 'pg') return false;
    return this.db.tx(async (q: Queryable) => {
      await q.query("select pg_advisory_xact_lock(hashtext('analytics-admin-read-budget-v1')::bigint)");
      const clock = await q.one<{ minute_epoch: string }>(
        'select floor(extract(epoch from clock_timestamp()) / 60)::bigint::text as minute_epoch');
      const minute = Number(clock?.minute_epoch);
      if (!Number.isSafeInteger(minute) || minute < 0 || !/^\d+$/.test(clock?.minute_epoch ?? '')) return false;
      const rows = await q.query<BudgetRow>(
        'select budget_key, minute_epoch::text, used from analytics_admin_read_budget where budget_key in ($1,$2) for update',
        [globalKey, actor]);
      const counts = new Map<string, number>();
      for (const row of rows) {
        const previous = Number(row.minute_epoch);
        if ((row.budget_key !== globalKey && row.budget_key !== actor) || counts.has(row.budget_key) ||
            !/^\d+$/.test(row.minute_epoch) || !Number.isSafeInteger(previous) || previous > minute ||
            !Number.isInteger(row.used) || row.used < 1 || row.used > 10000) return false;
        counts.set(row.budget_key, previous === minute ? row.used : 0);
      }
      const globalUsed = counts.get(globalKey) ?? 0, actorUsed = counts.get(actor) ?? 0;
      if (globalUsed >= this.policy.globalPerMinute || actorUsed >= this.policy.actorPerMinute) return false;
      await q.query(`
        insert into analytics_admin_read_budget(budget_key,minute_epoch,used)
        values ($1,$3,$4),($2,$3,$5)
        on conflict (budget_key) do update set minute_epoch=excluded.minute_epoch, used=excluded.used
      `, [globalKey, actor, minute, globalUsed + 1, actorUsed + 1]);
      return true;
    });
  }
}
export class PgFeatureUsageReleaseStore implements FeatureReviewProvider {
  constructor(private db: Db, private source: CanonicalFeatureReleaseSource,
    private budget: AnalyticsAdminReadBudget, private now: () => Date = () => new Date()) {}
  async reserveRead(actorId: string): Promise<boolean> {
    return this.db.driver === 'pg' && this.budget.reserve(actorId);
  }
  async readPublished(): Promise<Release | null> {
    if (this.db.driver !== 'pg') return null;
    const selected = await this.db.one<Approval>(selectedApprovalSql);
    if (!validApproval(selected)) return null;
    const sourceRelease = await this.source.readFrozen(selected.release_id);
    if (!sourceRelease || sourceRelease.plan.releaseId !== selected.release_id) return null;
    // Detach the checked snapshot from mutable source caches before returning it.
    const release = structuredClone(sourceRelease);
    const commitments = featureReleaseCommitments(release, this.now());
    if (commitments.sourceSha256 !== selected.source_sha256 ||
        commitments.reportSha256 !== selected.report_sha256) return null;
    return release;
  }
  async authorizeDisclosure(input: { releaseId: string; digest: string }): Promise<boolean> {
    if (this.db.driver !== 'pg' || !releaseOk(input.releaseId) || !digestOk(input.digest)) return false;
    // Reread the selection and revocation immediately before delivery.
    // Approval is immutable and issued out-of-band, never on a read.
    const selected = await this.db.one<Approval>(selectedApprovalSql);
    return validApproval(selected) && selected.release_id === input.releaseId &&
      selected.report_sha256 === input.digest;
  }
}
