import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeAdminAuditSignals as summarize,type AuditObservation,type AuditSignalPolicy} from '../src/domain/adminAuditSignals.ts';
const actor='00000000-0000-4000-8000-000000000001', other='00000000-0000-4000-8000-000000000002';
const policy:AuditSignalPolicy={revision:'test-only',windowMs:100,thresholds:{
  role_change:{warning:2,critical:3},financial_adjustment:{warning:2,critical:4},sensitive_settings:{warning:1,critical:3}
}};
const e:AuditObservation={id:'1',actorId:actor,action:'user.roles',target:'private-target',occurredAtMs:110};
const run=(observations:AuditObservation[],coverage:'complete'|'partial'|'unavailable'='complete')=>
  summarize({fromMs:100,toMs:200,coverage,observations,policy});
test('distinct events trigger configured severity with stable key across escalation',()=>{
  const a=run([e,{...e,id:'2'}]),b=run([e,{...e,id:'2'},{...e,id:'3',occurredAtMs:190}]);
  assert.equal(a.signals[0]?.severity,'warning');assert.equal(b.signals[0]?.severity,'critical');
  assert.equal(a.signals[0]?.dedupKey,b.signals[0]?.dedupKey);assert.equal(b.signals[0]?.eventCount,3);
  assert.equal(JSON.stringify(b).includes('private-target'),false);
});
test('exact audit duplicates and actions of distinct actors do not inflate counts',()=>{
  assert.equal(run([e,e,{...e,id:'2',actorId:other}]).signals.length,0);
});
test('classification uses actual audit action and settings section, unknown events separate',()=>{
  const r=run([{...e,action:'settings.update',target:'fees'},{...e,id:'2',action:'settings.update',target:'chat'},
    {...e,id:'3',action:'privacy.export'},{...e,id:'4',action:'balance.adjust'},{...e,id:'5',action:'client.bonus'}]);
  assert.deepEqual(r.signals.map(s=>s.category).sort(),['financial_adjustment','sensitive_settings']);
  assert.equal(r.unclassifiedEvents,2);
});
test('null actor is counted separately and not attributed to an administrator',()=>{
  const r=run([{...e,actorId:null},{...e,id:'2',actorId:null}]);
  assert.equal(r.unattributedSensitiveEvents,2);assert.equal(r.signals.length,0);
});
test('conflicting duplicate, foreign time and malformed bigint or actor fail closed',()=>{
  for(const rows of [[e,{...e,actorId:other}],[{...e,occurredAtMs:200}],[{...e,id:'9223372036854775808'}],[{...e,actorId:'staff'}]]){
    assert.equal(run(rows).status,'invalid');assert.deepEqual(run(rows).signals,[]);
  }
});
test('partial/unavailable window is not an all-clear',()=>{
  for(const coverage of ['partial','unavailable'] as const){
    const r=run([e,{...e,id:'2'}],coverage);assert.equal(r.status,coverage);assert.equal(r.unclassifiedEvents,null);assert.deepEqual(r.signals,[]);
  }
});
test('invalid policy, misaligned windows and oversized inputs cannot trigger signals',()=>{
  assert.equal(summarize({fromMs:101,toMs:201,coverage:'complete',observations:[e],policy}).status,'invalid');
  assert.equal(summarize({fromMs:100,toMs:200,coverage:'complete',observations:[e],policy:{...policy,thresholds:{...policy.thresholds,role_change:{warning:3,critical:2}}}}).status,'invalid');
  assert.equal(run(Array.from({length:20001},()=>e)).status,'invalid');
});
