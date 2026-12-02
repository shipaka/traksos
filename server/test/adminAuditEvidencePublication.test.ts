import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuditEvidencePublication as create} from '../src/ops/adminAuditEvidencePublication.ts';
import {fixture,caller,raw} from './adminAuditPublicationFixture.ts';
test('actual T13 verifier and mapped projection precede disabled-only CAS with exact generation',async()=>{
  const f=fixture(),input=f.input();
  assert.deepEqual(await create(f.db,f.opts)!(input),{status:'published_disabled',generation:'43'});
  assert.equal(f.count(),1);
  const cas=f.calls.find(c=>c.sql.includes('admin_audit_publish_disabled'))!;
  assert.ok(cas);assert.equal(cas.params?.[2],'42');assert.equal(cas.params?.[3],f.opts.keyId);
  assert.deepEqual(JSON.parse(String(cas.params?.[5])),input.window);
  assert.deepEqual(JSON.parse(String(cas.params?.[6])),input.attestation);assert.equal(cas.params?.[7],270);
  assert.ok(f.calls.findIndex(c=>c.sql.includes('from audit_log'))<f.calls.indexOf(cas));
});
test('missing approval, malformed evidence and changed projection never dispatch CAS',async()=>{
  for(const o of [{raw:[]},{raw:[{...raw,at_ms:'151'}]},{raw:[raw,raw]},{raw:Array(20001).fill(raw)}]){
    const f=fixture(o);assert.deepEqual(await create(f.db,f.opts)!(f.input()),{status:'unavailable'});
    assert.ok(!f.calls.some(c=>c.sql.includes('admin_audit_publish_disabled')));
  }
  const f=fixture(),input=f.input();input.approval.signature='0'.repeat(128);
  assert.deepEqual(await create(f.db,f.opts)!(input),{status:'unavailable'});
  assert.ok(!f.calls.some(c=>c.sql.includes('from audit_log')));
});
test('wrong login/database, standby and read-only mode denied before source',async()=>{
  for(const first of [{...caller,login:'runtime'},{...caller,effective:'runtime'},{...caller,db:'other'},
    {...caller,primary:false},{...caller,read_only:'on'}]){
    const f=fixture({first});assert.deepEqual(await create(f.db,f.opts)!(f.input()),{status:'unavailable'});
    assert.ok(!f.calls.some(c=>c.sql.includes('from audit_log')));
  }
});
test('final clock, session and backend fences stop CAS',async()=>{
  for(const last of [{...caller,backend_pid:1235},{...caller,now_ms:'219'},{...caller,now_ms:'270'},{...caller,effective:'other'}]){
    const f=fixture({last});assert.deepEqual(await create(f.db,f.opts)!(f.input()),{status:'unavailable'});
    assert.ok(!f.calls.some(c=>c.sql.includes('admin_audit_publish_disabled')));
  }
});
test('CAS conflict not retried; malformed result or ambiguous commit unavailable',async()=>{
  const f=fixture({cas:null});assert.deepEqual(await create(f.db,f.opts)!(f.input()),{status:'conflict'});assert.equal(f.count(),1);
  for(const o of [{cas:{generation:'44'}},{commitFails:true}]){
    const g=fixture(o);assert.deepEqual(await create(g.db,g.opts)!(g.input()),{status:'unavailable'});assert.equal(g.count(),1);
  }
});
test('disabled, sandbox or wrong driver cannot create publisher',()=>{
  const f=fixture();assert.equal(create(null as never,null),null);
  for(const o of [null,{...f.opts,enabled:false},{...f.opts,sandbox:true},{...f.opts,expectedDatabase:'sandbox_test'}]){
    assert.equal(create(f.db,o),null);
  }
  assert.equal(create({...f.db,driver:'mini'},f.opts),null);assert.equal(f.count(),0);
});
