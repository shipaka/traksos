import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticFilters } from '../src/domain/diagnosticFilters.ts';
import { HttpError } from '../src/http/router.ts';

const parse = (query: string) => diagnosticFilters(new URLSearchParams(query));
function rejects(query: string) {
  assert.throws(() => parse(query), (error: unknown) =>
    error instanceof HttpError && error.status === 400 && error.code === 'diagnostic_filter_invalid');
}

test('diagnostic filters: omitted filters retain existing default', () => {
  assert.deepEqual(parse(''), {status: null, category: null, since: null, until: null, requestId: null, limit: 200});
});

test('diagnostic filters: all recorded categories are supported', () => {
  for (const category of ['http_server_error','auth_login_rejected','auth_sms_request_rejected']) {
    assert.equal(parse('category=' + category).category, category);
  }
  rejects('category=unknown');
});

test('diagnostic filters: status and limit are bounded integers', () => {
  assert.equal(parse('status=500&limit=1000').status, 500);
  assert.equal(parse('status=500&limit=1000').limit, 1000);
  for (const query of ['status=000','status=600','status=500.5','limit=0','limit=1.5','limit=1001','limit=1e2','limit=','limit=-1']) rejects(query);
});

test('diagnostic filters: canonical UUID shape required', () => {
  const id = 'b438695b-02c0-4e73-87f2-d0a8a1ab8bfb';
  assert.equal(parse('requestId=' + id).requestId, id);
  rejects('requestId=' + '-'.repeat(36));
  rejects('requestId=1234');
});

test('diagnostic filters: normalize zoned times and reject ambiguous or impossible dates', () => {
  const filters = diagnosticFilters(new URLSearchParams({since: '2026-11-29T03:00:00+03:00', until: '2026-11-30'}));
  assert.equal(filters.since, '2026-11-29T00:00:00.000Z');
  assert.equal(filters.until, '2026-11-30T00:00:00.000Z');
  for (const query of ['since=2026-02-30','since=2026-11-29T12:00','since=2026-11-29T24:00Z','since=bad','since=2026-11-30&until=2026-11-29']) rejects(query);
});

test('diagnostic filters: duplicate known filters cannot silently broaden results', () => {
  rejects('category=http_server_error&category=auth_sms_request_rejected');
  rejects('requestId=invalid&requestId=invalid');
});
