import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Router } from '../src/http/router.ts';
import { diagnosticRouteProjection } from '../src/http/diagnosticRouteProjection.ts';
import { setup, ok } from './helpers.ts';

test('legacy diagnostic route projection emits only registered metadata or a fixed fallback', () => {
  const r = new Router();
  r.get('/api/test-legacy/:id', false, () => ({}));
  for (const path of ['/api/test-legacy/private-id', '/api/test-legacy/:id', '/api/test-legacy/private-id/']) {
    assert.deepEqual(diagnosticRouteProjection(r, 'GET', path), {method:'GET', path:'/api/test-legacy/:id'});
  }
  for (const [method, path] of [
    ['PRIVATE-METHOD','/api/test-legacy/private-id'],
    ['GET','/private-unregistered'],
    ['GET','/api/test-legacy/%E0%A4%A'],
    ['UNKNOWN','/unmatched'],
  ]) {
    assert.deepEqual(diagnosticRouteProjection(r, method, path), {method:'UNKNOWN',path:'/unmatched'});
  }
});

test('admin HTTP journal masks legacy route data without rewriting stored evidence', {timeout:60000}, async () => {
  const t = await setup();
  try {
    const admin = await t.login('+79990000001');
    const client = await t.login('+79997774561','client');
    t.app.router.get('/api/test-legacy/:id', false, () => ({}));
    const fixtures = [
      {id:randomUUID(),method:'GET',path:'/api/test-legacy/private-identifier',expected:'/api/test-legacy/:id',expectedMethod:'GET'},
      {id:randomUUID(),method:'PRIVATE-METHOD',path:'/private-unregistered',expected:'/unmatched',expectedMethod:'UNKNOWN'},
      {id:randomUUID(),method:'GET',path:'/api/test-legacy/%E0%A4%A',expected:'/unmatched',expectedMethod:'UNKNOWN'},
      {id:randomUUID(),method:'GET',path:'/api/test-legacy/:id',expected:'/api/test-legacy/:id',expectedMethod:'GET'},
    ];
    for (const f of fixtures) {
      await t.db.query(`insert into diagnostic_events(request_id,category,method,path,status,code)
        values ($1,'http_server_error',$2,$3,500,'internal')`,[f.id,f.method,f.path]);
    }
    for (const f of fixtures) {
      const url = '/api/admin/diagnostics?requestId='+f.id;
      assert.equal((await t.api('GET',url,undefined,client.token)).status,403);
      const result = ok(await t.api('GET',url,undefined,admin.token));
      assert.equal(result.rows.length,1);
      assert.equal(result.rows[0].request_id,f.id);
      assert.equal(result.rows[0].path,f.expected);
      assert.equal(result.rows[0].method,f.expectedMethod);
      assert.equal(result.rows[0].status,500);
      assert.equal(result.rows[0].code,'internal');
      const stored = await t.db.one<{path:string;method:string}>('select path,method from diagnostic_events where request_id=$1',[f.id]);
      assert.deepEqual(stored,{path:f.path,method:f.method});
    }
  } finally { await t.close(); }
});
