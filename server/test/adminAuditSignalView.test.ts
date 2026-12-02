import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditSignalView as view,AUDIT_CARD_MAX_AGE_MS,type AuditCardScope,type AuditCardEnvelope} from '../../web/src/screens/adminAuditSignalView.ts';
const scope:AuditCardScope={ownerCapability:'local-owner-cap',sessionGeneration:'session-1',requestGeneration:3,fromMs:100,toMs:200};
const payload={status:'available',coverage:'mapped_actions_only',fromMs:100,toMs:200,counts:{
  role_change:{warning:2,critical:1},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:1,critical:0}},unattributedEvents:1};
const env:AuditCardEnvelope={scope:{...scope},startedAtMs:200,receivedAtMs:210,payload};
const get=(p:unknown)=>view(scope,{...env,payload:p},220,true,true);
test('valid fixed window returns only approved aggregates',()=>{
  assert.deepEqual(get(payload),{status:'available',fromMs:100,toMs:200,counts:payload.counts,unattributedEvents:1});
});
test('no owner scope, offline or background hides all previous data',()=>{
  assert.deepEqual(view(null,env,220,true,true),{status:'hidden'});
  assert.deepEqual(view(scope,env,220,false,true),{status:'hidden'});
  assert.deepEqual(view(scope,env,220,true,false),{status:'hidden'});
});
test('scope session request and window changes discard in-flight data',()=>{
  for(const s of [{...scope,ownerCapability:'changed'},{...scope,sessionGeneration:'new'},{...scope,requestGeneration:4},{...scope,fromMs:200,toMs:300}])
    assert.deepEqual(view(s,env,220,true,true),{status:'unavailable'});
});
test('age measured since request start and clock rollback fail closed',()=>{
  assert.deepEqual(view(scope,env,200+AUDIT_CARD_MAX_AGE_MS,true,true),{status:'unavailable'});
  assert.deepEqual(view(scope,env,209,true,true),{status:'unavailable'});
  assert.deepEqual(view(scope,{...env,startedAtMs:211},220,true,true),{status:'unavailable'});
});
test('unknown or leaking payload fields rejected including nested data',()=>{
  for(const p of [{...payload,actorId:'private'},{...payload,counts:{...payload.counts,role_change:{warning:2,critical:1,actorId:'private'}}},
    {...payload,coverage:'full'},{...payload,fromMs:0},{...payload,counts:{...payload.counts,other:{warning:0,critical:0}}}])
    assert.deepEqual(get(p),{status:'unavailable'});
});
test('invalid count and impossible combined budget rejected',()=>{
  for(const n of [-1,0.5,NaN,20001,20000])assert.deepEqual(get({...payload,unattributedEvents:n}),{status:'unavailable'});
});
test('unavailable is not rendered as zero, valid zero remains limited coverage',()=>{
  assert.deepEqual(get({status:'not_available'}),{status:'unavailable'});
  const zero={...payload,unattributedEvents:0,counts:{role_change:{warning:0,critical:0},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:0,critical:0}}};
  assert.equal(get(zero).status,'available');
});
