import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectFeatureReview, readFeatureReview, type FeatureReviewPlan, type FeatureReviewSnapshot, type FeatureReviewProvider } from '../src/services/featureUsageReport.ts';
import { registerFeatureUsageReview } from '../src/http/featureUsageReportRoutes.ts';
import { Router } from '../src/http/router.ts';

const now = () => new Date('2026-12-01T10:00:00Z');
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
test('report reveals recommendation only, not rates, counts or hidden registry entries', () => {
  const { plan, snapshot } = fixture();
  plan.scopes = [...plan.scopes, { feature: 'missing', role: 'client', criticality: 'ordinary' }];
  const report = projectFeatureReview(plan, snapshot, now());
  assert.deepEqual(report.rows, [{ feature: 'repair.history', role: 'client', recommendation: 'review_candidate' }]);
  assert.equal(JSON.stringify(report).includes('missing'), false);
  assert.equal(JSON.stringify(report).includes('eligibleSessions'), false);
  assert.equal(JSON.stringify(report).includes('BasisPoints'), false);
});
test('small numerator, zero, small complement and absent evidence all omit the row', () => {
  for (const usedSessions of [0, 4, 998, 1000]) {
    const { plan, snapshot } = fixture();
    snapshot.rows[0]!.current.usedSessions = usedSessions;
    assert.deepEqual(projectFeatureReview(plan, snapshot, now()).rows, []);
  }
  const { plan, snapshot } = fixture();
  snapshot.rows = [];
  assert.equal(projectFeatureReview(plan, snapshot, now()).status, 'no_visible_groups');
});
test('wrong revision, unclosed report, unfrozen data, wrong role or window reject', () => {
  const cases: ((f: ReturnType<typeof fixture>) => void)[] = [
    f => { f.snapshot.registryRevision = 'r2'; },
    f => { f.snapshot.frozen = false; },
    f => { f.plan.current.end = '2026-12-02'; },
    f => { f.snapshot.rows[0]!.role = 'master'; },
    f => { f.snapshot.rows[0]!.reference.start = '2025-11-02'; },
    f => { f.snapshot.rows = [...f.snapshot.rows, f.snapshot.rows[0]!]; },
  ];
  for (const mutate of cases) {
    const f = fixture(); mutate(f);
    assert.throws(() => projectFeatureReview(f.plan, f.snapshot, now()));
  }
});
test('criticality mismatch is rejected and protected scope never disclosed', () => {
  const { plan, snapshot } = fixture();
  plan.scopes[0]!.criticality = 'critical';
  assert.throws(() => projectFeatureReview(plan, snapshot, now()), /scope mismatch/);
  snapshot.rows[0]!.criticality = 'critical';
  assert.deepEqual(projectFeatureReview(plan, snapshot, now()).rows, []);
});
function provider() {
  const events: string[] = [];
  const f = fixture();
  const p: FeatureReviewProvider = {
    async reserveRead(actorId) { events.push('budget:' + actorId); return true; },
    async readPublished() { events.push('read'); return f; },
    async authorizeDisclosure(input) { events.push('disclose:' + input.digest); return true; },
  };
  return { p, events };
}
test('permission rechecked before source and after disclosure; same frozen release has stable digest', async () => {
  const { p, events } = provider();
  const authorize = async () => { events.push('auth'); return true; };
  const a = await readFeatureReview(p, 'admin1', authorize, now);
  const b = await readFeatureReview(p, 'admin1', authorize, now);
  assert.deepEqual(a, b);
  assert.deepEqual(events.slice(0, 4), ['auth', 'budget:admin1', 'read', 'auth']);
  assert.match(events[4]!, /^disclose:[a-f0-9]{64}$/);
  assert.equal(events[4], events[10]);
  assert.equal(events[5], 'auth');
});
test('budget, disclosure authority and revoked session fail closed', async () => {
  const { p, events } = provider();
  assert.equal((await readFeatureReview(p, 'admin1', async () => false, now)).status, 'denied');
  assert.deepEqual(events, []);
  let checks = 0;
  assert.equal((await readFeatureReview(p, 'admin1', async () => ++checks < 3, now)).status, 'denied');
  p.authorizeDisclosure = async () => false;
  assert.equal((await readFeatureReview(p, 'admin1', async () => true, now)).status, 'unavailable');
  p.reserveRead = async () => false;
  assert.equal((await readFeatureReview(p, 'admin1', async () => true, now)).status, 'limited');
});
test('route is not registered without explicit dependencies', () => {
  const router = new Router();
  registerFeatureUsageReview(router);
  assert.equal(router.match('GET', '/api/admin/analytics/feature-review'), null);
  registerFeatureUsageReview(router, { provider: provider().p, authorize: async () => false, now });
  assert.deepEqual(router.match('GET', '/api/admin/analytics/feature-review')?.route.auth, ['admin']);
});
