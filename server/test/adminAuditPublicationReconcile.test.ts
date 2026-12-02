import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuditPublicationReconcile as create} from '../src/ops/adminAuditPublicationReconcile.ts';
import {fixture,caller} from './adminAuditPublicationFixture.ts';
test('exact current-state match is distinct from historical receipt or retry',async()=>{
  const f=fixture({readOnly:true}),i=f.input();
  assert.deepEqual(await create(f.db,f.opts)!(i),{status:'current_match',generation:'43'});
  assert.equal(f.count(),1);
  assert.equal(f.calls[0].sql,'set transaction isolation level repeatable read read only');
  const current=f.calls.find(c=>c.sql.includes('admin_audit_publication_current'))!;
  assert.equal(current.params?.[2],'43');assert.deepEqual(JSON.parse(String(current.params?.[6])),i.attestation);
  assert.ok(!f.calls.some(c=>c.sql.includes('from audit_log')||c.sql.includes('admin_audit_publish_disabled')));
});
test('missing or superseded current state cannot authorize retry',async()=>{
  const f=fixture({readOnly:true,current:{matches:false}});
  assert.deepEqual(await create(f.db,f.opts)!(f.input()),{status:'unresolved'});assert.equal(f.count(),1);
  for(const current of [null,{}, {matches:'true'}]){
    const g=fixture({readOnly:true,current});assert.deepEqual(await create(g.db,g.opts)!(g.input()),{status:'unavailable'});
  }
});
test('expired or invalid approval rejected before reconciliation query',async()=>{
  const f=fixture({readOnly:true,first:{...caller,read_only:'on',now_ms:'270'}});
  assert.deepEqual(await create(f.db,f.opts)!(f.input()),{status:'unavailable'});
  assert.ok(!f.calls.some(c=>c.sql.includes('admin_audit_publication_current')));
});
test('changed backend or read-only authority and commit failures deny positive confirmation',async()=>{
  for(const o of [{last:{...caller,read_only:'on',backend_pid:1235}},
    {last:{...caller,read_only:'on',effective:'runtime'}},{last:{...caller,read_only:'on',now_ms:'270'}},{commitFails:true}]){
    const f=fixture({readOnly:true,...o});assert.deepEqual(await create(f.db,f.opts)!(f.input()),{status:'unavailable'});
  }
});
test('separate read-only transaction required, no write fallback',async()=>{
  const f=fixture();assert.deepEqual(await create(f.db,f.opts)!(f.input()),{status:'unavailable'});
  assert.ok(!f.calls.some(c=>c.sql.includes('admin_audit_publication_current')));
});
