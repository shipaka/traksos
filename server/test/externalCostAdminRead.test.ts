import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { Router, type AuthUser, HttpError } from '../src/http/router.ts';
import {
  readExternalCostAdmin, type ExternalCostQuery, type ExternalCostSnapshot, type ExternalCostSource,
} from '../src/services/externalCostAdminRead.ts';
import { parseExternalCostQuery, registerExternalCostAdminRoutes } from '../src/http/externalCostAdminRoutes.ts';
import type { ExpenseFact, ExpenseCoverage } from '../src/domain/externalCostEvidence.ts';

const admin: AuthUser = {id: 'admin-id', phone: '', name: null, roles: ['admin'], status: 'active', owner_id: null};
const scope = {accountingKey: 'org-a', serviceKey: 'sms', currency: 'RUB'};
const input: ExternalCostQuery = {
  ...scope, baselineStartDay: '2026-11-01', baselineEndDay: '2026-11-02',
  currentStartDay: '2026-11-02', currentEndDay: '2026-11-03',
};
const now = () => new Date('2026-11-03T12:00:00Z');
const fact = (day: string, operationKey: string, amountMinor: number): ExpenseFact => ({
  ...scope, day, operationKey, amountMinor, sourceRef: 'private-invoice-' + operationKey,
  state: 'reconciled', category: 'variable', kind: 'charge',
});
const coverage = (day: string): ExpenseCoverage => ({...scope, day, complete: true, usage: null});
function ready(): Extract<ExternalCostSnapshot, {status: 'ready'}> {
  return {
    status: 'ready', scope,
    baseline: {facts: [fact(input.baselineStartDay, 'p1', 10000)], coverage: [coverage(input.baselineStartDay)]},
    current: {facts: [fact(input.currentStartDay, 'p2', 15000)], coverage: [coverage(input.currentStartDay)]},
    policy: {minimumIncreaseMinor: 1000, increaseBps: 2000},
  };
}
function fixture(snapshot: ExternalCostSnapshot = ready(), live = true) {
  const calls: string[] = [];
  const q = {
    async one(sql: string, params: unknown[]) {
      calls.push('live');
      assert.match(sql, /admin_preview_until is null for share/);
      assert.match(sql, /deleted_at is null/);
      assert.deepEqual(params, [admin.id]);
      return live ? {id: admin.id} : null;
    },
  } as unknown as Queryable;
  const db = {async tx<T>(fn: (q: Queryable) => Promise<T>) { return fn(q); }} as Db;
  const source: ExternalCostSource = {
    async readAuthorizedSnapshot(reader, actorId, request) {
      calls.push('source');
      assert.equal(reader, q);
      assert.equal(actorId, admin.id);
      assert.deepEqual(request, input);
      return snapshot;
    },
  };
  return {db, source, calls};
}
const forbiddenError = (e: unknown) => e instanceof HttpError && e.status === 403;
const badError = (e: unknown) => e instanceof HttpError && e.status === 400;

test('non-admin and revoked admin cannot access source', async () => {
  const f = fixture();
  for (const actor of [{...admin, roles: ['moderator']}, {...admin, status: 'blocked'}]) {
    await assert.rejects(readExternalCostAdmin(f.db, f.source, actor, input, now), forbiddenError);
  }
  assert.deepEqual(f.calls, []);
  const revoked = fixture(ready(), false);
  await assert.rejects(readExternalCostAdmin(revoked.db, revoked.source, admin, input, now), forbiddenError);
  assert.deepEqual(revoked.calls, ['live']);
});

test('server-side financial scope must be authorized separately', async () => {
  const denied = fixture({status: 'denied'});
  await assert.rejects(readExternalCostAdmin(denied.db, denied.source, admin, input, now), forbiddenError);
  assert.deepEqual(denied.calls, ['live', 'source']);
  const mismatch = fixture({...ready(), scope: {...scope, accountingKey: 'org-b'}});
  assert.deepEqual(await readExternalCostAdmin(mismatch.db, mismatch.source, admin, input, now),
    {status: 'unknown', reason: 'scope_mismatch'});
});

test('report uses trusted policy, excludes underlying private references', async () => {
  const f = fixture();
  const report = await readExternalCostAdmin(f.db, f.source, admin, input, now);
  assert.equal(report.status, 'report');
  assert.equal(report.anomaly.status, 'increase');
  assert.equal(report.baseline.status, 'complete');
  assert.equal(report.baseline.evidenceCount, 1);
  assert.doesNotMatch(JSON.stringify(report), /private-invoice|sourceRef|operationKey|evidenceRefs/);
  assert.deepEqual(f.calls, ['live', 'source']);
});

test('source unavailable, missing policy and incomplete periods remain unknown', async () => {
  const unavailable = fixture({status: 'unavailable'});
  assert.deepEqual(await readExternalCostAdmin(unavailable.db, unavailable.source, admin, input, now),
    {status: 'unknown', reason: 'source_unavailable'});
  const noPolicy = fixture({...ready(), policy: null});
  const report = await readExternalCostAdmin(noPolicy.db, noPolicy.source, admin, input, now);
  assert.equal(report.status, 'report');
  assert.deepEqual(report.anomaly, {status: 'unknown', reason: 'policy_unavailable'});
  const gap = fixture({...ready(), current: {facts: [], coverage: []}});
  const missing = await readExternalCostAdmin(gap.db, gap.source, admin, input, now);
  assert.equal(missing.status, 'report');
  assert.deepEqual(missing.current, {status: 'unknown', reason: 'coverage_gap'});
  assert.deepEqual(missing.anomaly, {status: 'unknown', reason: 'incomplete_data'});
});

test('same canonical posting across disjoint periods blocks report', async () => {
  const duplicate = fixture({...ready(), current: {
    facts: [fact(input.currentStartDay, 'p1', 15000)], coverage: [coverage(input.currentStartDay)],
  }});
  assert.deepEqual(await readExternalCostAdmin(duplicate.db, duplicate.source, admin, input, now),
    {status: 'unknown', reason: 'cross_period_duplicate'});
});

test('invalid, future and overlapping windows rejected before source', async () => {
  const f = fixture();
  for (const patch of [
    {currentEndDay: '2026-11-04'}, {currentStartDay: '2026-11-01'},
    {baselineStartDay: '2026-02-30'}, {currency: 'rub'},
  ]) await assert.rejects(readExternalCostAdmin(f.db, f.source, admin, {...input, ...patch}, now), badError);
  assert.deepEqual(f.calls, []);
});

test('strict route accepts only explicit report filters and has no write counterpart', () => {
  const params = new URLSearchParams({...input});
  assert.deepEqual(parseExternalCostQuery(params), input);
  for (const key of ['amountMinor', 'complete', 'increaseBps', 'accountingKey', '__proto__']) {
    const altered = new URLSearchParams(params);
    altered.append(key, '1');
    assert.throws(() => parseExternalCostQuery(altered), badError);
  }
  const f = fixture();
  const router = new Router();
  registerExternalCostAdminRoutes(router, f.db, f.source, now);
  const path = '/api/admin/external-costs/comparison';
  assert.deepEqual(router.match('GET', path)?.route.auth, ['admin']);
  assert.equal(router.match('POST', path), null);
  assert.equal(router.match('PATCH', path), null);
});
