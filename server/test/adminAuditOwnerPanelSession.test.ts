import test from 'node:test';
import assert from 'node:assert/strict';
import {captureOwnerPanelSession as capture,liveOwnerPanelSession as live,ownerPanelCanDisplay as display} from '../../web/src/screens/adminAuditOwnerPanelSession.ts';
import type {AuditLifecycleSnapshot} from '../../web/src/screens/adminAuditSignalLifecycle.ts';
const current={ownerCapability:'local',sessionGeneration:'g1',requestGeneration:1,fromMs:100,toMs:200};
const payload={status:'available',coverage:'mapped_actions_only',fromMs:100,toMs:200,counts:{
  role_change:{warning:1,critical:0},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:0,critical:0}},unattributedEvents:0};
const snapshot:AuditLifecycleSnapshot={current,envelope:{scope:current,startedAtMs:10,receivedAtMs:20,payload},deadlineMs:100};
test('explicit enabled and valid parent generation required',()=>{
  assert.equal(capture(false,'g1','token'),null);
  assert.equal(capture(true,null,'token'),null);
  assert.equal(capture(true,'g1',null),null);
  assert.equal(capture(true,' g1','token'),null);
  assert.equal(live(capture(true,'g1','token'),true,'g1','token'),'g1');
});
test('captured bearer and generation cannot silently change',()=>{
  const s=capture(true,'g1','token');
  assert.equal(live(s,true,'g2','token'),null);
  assert.equal(live(s,true,'g1','new'),null);
  assert.equal(live(s,false,'g1','token'),null);
});
test('display only for exact live generation and complete validated summary',()=>{
  assert.equal(display(snapshot,'g1',20,true,true),true);
  assert.equal(display(snapshot,'g2',20,true,true),false);
  assert.equal(display(snapshot,null,20,true,true),false);
  assert.equal(display({...snapshot,envelope:null},'g1',20,true,true),false);
});
test('exact deadline, invalid clock and background/offline suppress view',()=>{
  assert.equal(display(snapshot,'g1',100,true,true),false);
  assert.equal(display(snapshot,'g1',19,true,true),false);
  assert.equal(display(snapshot,'g1',20,false,true),false);
  assert.equal(display(snapshot,'g1',20,true,false),false);
});
test('extra private field or mismatched scope cannot be displayed',()=>{
  assert.equal(display({...snapshot,envelope:{...snapshot.envelope!,payload:{...payload,actor:'private'}}},'g1',20,true,true),false);
  assert.equal(display({...snapshot,envelope:{...snapshot.envelope!,scope:{...current,requestGeneration:2}}},'g1',20,true,true),false);
});
