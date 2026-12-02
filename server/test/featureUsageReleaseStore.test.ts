import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db, Queryable } from '../src/db/index.ts';
import { AnalyticsAdminReadBudget, PgFeatureUsageReleaseStore, featureReleaseCommitments } from '../src/services/featureUsageReleaseStore.ts';
import type { FeatureReviewPlan, FeatureReviewSnapshot } from '../src/services/featureUsageReport.ts';

const now = () => new Date('2026-12-01T10:00:00Z');
const actor = '11111111-1111-4111-8111-111111111111';
const actorKey = 'actor:' + actor;
function fixture() {
  const scope = { feature: 'repair.history', role: 'client', criticality: 'ordinary' as const };
  const plan: FeatureReviewPlan = { releaseId: 'november-2026', registryRevision: 'r1', methodologyRevision: 'm1',
    current: { start: '2026-11-01', end: '2026-12-01' }, reference: { start: '2025-11-01', end: '2025-12-01' },
    scopes: [scope], minimumCell: 5, policy: { minEligibleSessions: 100, lowUsageBasisPoints: 200 } };
  const snapshot: FeatureReviewSnapshot = { releaseId: plan.releaseId, registryRevision: 'r1', methodologyRevision: 'm1', frozen: true,
    rows: [{ ...scope, comparable: true,
      current: { ...plan.current, coverage: 'complete', eligibleSessions: 1000, usedSessions: 10 },
      reference: { ...plan.reference, coverage: 'complete', eligibleSessions: 1000, usedSessions: 15 } }] };
  return { plan, snapshot };
}
type BudgetRow = { budget_key: string; minute_epoch: string; used: number };
function fake() {
  const release = fixture();
  const c = featureReleaseCommitments(release, now());
  const approval = { release_id: release.plan.releaseId, source_sha256: c.sourceSha256, report_sha256: c.reportSha256 };
  const state = { approval: approval as typeof approval | null, minute: '500', rows: [] as BudgetRow[],
    calls: [] as string[], writes: [] as unknown[][], sourceReads: 0 };
  const q: Queryable = {
    async one<T>(sql: string): Promise<T | null> {
      state.calls.push(sql);
      return (sql.includes('minute_epoch') ? { minute_epoch: state.minute } : state.approval) as T | null;
    },
    async query<T>(sql: string, params?: unknown[]): Promise<T[]> {
      state.calls.push(sql);
      if (sql.includes('for update')) return state.rows as T[];
      if (sql.includes('insert into')) state.writes.push(params ?? []);
      return [];
    },
  };
  const db: Db = { ...q, driver: 'pg', tx: async fn => fn(q), exec: async () => {}, close: async () => {} };
  const budget = new AnalyticsAdminReadBudget(db, { actorPerMinute: 2, globalPerMinute: 5 });
  const store = new PgFeatureUsageReleaseStore(db, { async readFrozen() { state.sourceReads++; return release; } }, budget, now);
  return { state, release, approval, budget, db, store };
}
test('exact source commitment changes even if the coarse recommendation stays the same', () => {
  const release = fixture();
  const before = featureReleaseCommitments(release, now());
  release.snapshot.rows[0]!.current.usedSessions = 11;
  const after = featureReleaseCommitments(release, now());
  assert.notEqual(after.sourceSha256, before.sourceSha256);
  assert.equal(after.reportSha256, before.reportSha256);
});
test('preapproved exact source and report are required; revoked selection cannot disclose', async () => {
  const { state, release, approval, store } = fake();
  assert.deepEqual(await store.readPublished(), release);
  assert.equal(await store.authorizeDisclosure({ releaseId: approval.release_id, digest: approval.report_sha256 }), true);
  assert.equal(await store.authorizeDisclosure({ releaseId: approval.release_id, digest: '0'.repeat(64) }), false);
  release.snapshot.rows[0]!.current.usedSessions = 11;
  assert.equal(await store.readPublished(), null);
  state.approval = null;
  assert.equal(await store.authorizeDisclosure({ releaseId: approval.release_id, digest: approval.report_sha256 }), false);
  assert.equal(await store.readPublished(), null);
  assert.equal(state.sourceReads, 2);
  assert.ok(state.calls.every(sql => sql.includes('analytics_feature_release_revocations')));
});
test('shared actor/global reservations occur together under database clock and lock', async () => {
  const { budget, state } = fake();
  state.rows = [{ budget_key: 'global', minute_epoch: '500', used: 3 },
    { budget_key: actorKey, minute_epoch: '499', used: 2 }];
  assert.equal(await budget.reserve(actor), true);
  assert.match(state.calls[0]!, /pg_advisory_xact_lock/);
  assert.match(state.calls[1]!, /clock_timestamp/);
  assert.deepEqual(state.writes, [['global', actorKey, 500, 4, 1]]);
});
test('actor or global quota denial does not consume either counter', async () => {
  const { budget, state } = fake();
  state.rows = [{ budget_key: actorKey, minute_epoch: '500', used: 2 }];
  assert.equal(await budget.reserve(actor), false);
  state.rows = [{ budget_key: 'global', minute_epoch: '500', used: 5 }];
  assert.equal(await budget.reserve(actor), false);
  assert.deepEqual(state.writes, []);
});
test('invalid clock, clock rollback and noncanonical actor fail closed', async () => {
  const { budget, state } = fake();
  assert.equal(await budget.reserve('not-a-uuid'), false);
  assert.deepEqual(state.calls, []);
  state.rows = [{ budget_key: 'global', minute_epoch: '501', used: 1 }];
  assert.equal(await budget.reserve(actor), false);
  state.minute = '';
  assert.equal(await budget.reserve(actor), false);
  assert.deepEqual(state.writes, []);
});
test('no source access in mini database or absent published approval', async () => {
  const { store, db, state } = fake();
  state.approval = null;
  assert.equal(await store.readPublished(), null);
  assert.equal(state.sourceReads, 0);
  db.driver = 'mini';
  assert.equal(await store.reserveRead(actor), false);
  assert.equal(await store.readPublished(), null);
  assert.equal(state.sourceReads, 0);
});
