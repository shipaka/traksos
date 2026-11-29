import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/http/router.ts';
import { setup } from './helpers.ts';

test('diagnostic route metadata uses the registered template, not captured values', () => {
  const router = new Router();
  router.get('/api/orders/:id/photos/:photo', false, () => ({}));
  const matched = router.match('GET', '/api/orders/private-order/photos/private-photo/');
  assert.equal(matched?.route.template, '/api/orders/:id/photos/:photo');
  assert.deepEqual(matched?.params, {id: 'private-order', photo: 'private-photo'});
  assert.equal(router.match('POST', '/api/orders/private-order/photos/private-photo'), null);
});

test('HTTP diagnostics persist templates and safe fallback, not raw paths', {timeout: 60000}, async () => {
  const t = await setup();
  try {
    // Registered only on this isolated test app, not a production route.
    t.app.router.get('/api/test-diagnostics/:id', false, () => { throw new Error('injected fault'); });
    const result = await t.api('GET', '/api/test-diagnostics/private-identifier?secret=private-query');
    assert.equal(result.status, 500);
    const row = await t.db.one<{path:string,method:string,category:string}>(
      'select path,method,category from diagnostic_events where request_id=$1', [result.body.requestId]);
    assert.deepEqual(row, {path:'/api/test-diagnostics/:id',method:'GET',category:'http_server_error'});

    // Decoding malformed percent escapes throws before match returns.
    const malformed = await t.api('GET', '/api/test-diagnostics/%E0%A4%A');
    assert.equal(malformed.status, 500);
    const fallback = await t.db.one<{path:string,method:string}>(
      'select path,method from diagnostic_events where request_id=$1', [malformed.body.requestId]);
    assert.deepEqual(fallback, {path:'/unmatched',method:'UNKNOWN'});
  } finally { await t.close(); }
});

test('SMS rejection with trailing slash retains the canonical category and route', {timeout: 60000}, async () => {
  const t = await setup();
  try {
    const result = await t.api('POST', '/api/auth/code/', {});
    assert.equal(result.status, 400);
    const row = await t.db.one<{path:string,category:string}>(
      'select path,category from diagnostic_events where request_id=$1', [result.body.requestId]);
    assert.deepEqual(row, {path:'/api/auth/code',category:'auth_sms_request_rejected'});
  } finally { await t.close(); }
});
