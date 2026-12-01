import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeFeatureReview, featureReviewCanApply, featureReviewPeriodLabel } from '../../web/src/screens/featureUsageReviewView.ts';

const now = Date.parse('2026-12-01T10:00:00Z');
function fixture() {
  return {
    methodology: 'feature-review-v1', releaseId: 'november-2026',
    current: { start: '2026-11-01', end: '2026-12-01' },
    reference: { start: '2025-11-01', end: '2025-12-01' },
    status: 'visible_groups',
    rows: [{ feature: 'repair.history', role: 'client', recommendation: 'review_candidate' }],
  };
}
test('exact released report and inclusive UTC date labels', () => {
  const view = decodeFeatureReview(fixture(), now);
  assert.equal(view.status, 'visible_groups');
  if (view.status === 'unavailable') throw new Error('expected report');
  assert.equal(featureReviewPeriodLabel(view.current), '01.11.2026 — 30.11.2026 (UTC)');
  assert.deepEqual(view.rows, fixture().rows);
});
test('unavailable and empty visible groups stay distinct', () => {
  assert.deepEqual(decodeFeatureReview({ status: 'unavailable' }, now), { status: 'unavailable' });
  assert.equal(decodeFeatureReview({ ...fixture(), status: 'no_visible_groups', rows: [] }, now).status, 'no_visible_groups');
  assert.throws(() => decodeFeatureReview({ ...fixture(), rows: [] }, now));
});
test('reject extra counts, hidden identities, and duplicate or unexpected recommendations', () => {
  const f = fixture();
  for (const value of [
    { ...f, hiddenCount: 1 },
    { ...f, rows: [{ ...f.rows[0], usedSessions: 10 }] },
    { ...f, rows: [f.rows[0], f.rows[0]] },
    { ...f, rows: [{ ...f.rows[0], recommendation: 'delete' }] },
    { status: 'unavailable', rows: f.rows },
  ]) assert.throws(() => decodeFeatureReview(value, now));
});
test('reject future, overlapping, impossible or unequal windows', () => {
  const f = fixture();
  for (const value of [
    { ...f, current: { ...f.current, end: '2026-12-02' } },
    { ...f, reference: f.current },
    { ...f, reference: { start: '2025-02-30', end: '2025-04-01' } },
    { ...f, reference: { ...f.reference, end: '2025-11-30' } },
  ]) assert.throws(() => decodeFeatureReview(value, now));
});
test('late, cross-account, hidden or offline response cannot apply', () => {
  const input = { requestGeneration: 3, currentGeneration: 3, requestToken: 'a', currentToken: 'a', foreground: true, online: true };
  assert.equal(featureReviewCanApply(input), true);
  for (const changes of [{currentGeneration: 4}, {currentToken: 'b'}, {requestToken: null}, {foreground: false}, {online: false}]) {
    assert.equal(featureReviewCanApply({ ...input, ...changes }), false);
  }
});
