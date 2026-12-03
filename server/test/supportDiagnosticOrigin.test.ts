import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyDiagnosticOrigin,readDiagnosticOrigin,diagnosticOriginQuery} from '../../web/src/screens/supportDiagnosticOrigin.ts';

test('route classification emits only coarse known screens',()=>{
  assert.equal(classifyDiagnosticOrigin(['order','private-id'],'client'),'order_detail');
  assert.equal(classifyDiagnosticOrigin(['garage','private-id'],'client'),'garage');
  assert.equal(classifyDiagnosticOrigin(['work'],'performer','tow'),'tow_workspace');
  assert.equal(classifyDiagnosticOrigin(['work','me','money'],'performer'),'finance');
  assert.equal(classifyDiagnosticOrigin(['admin','user','private-id'],'admin'),'admin_workspace');
  assert.equal(classifyDiagnosticOrigin(['unknown?token=private'],'client'),'other');
  assert.equal(classifyDiagnosticOrigin([],'client'),'client_home');
});
test('newly registered tow without profile keeps its cabinet origin without guessing ambiguous roles',()=>{
  assert.equal(classifyDiagnosticOrigin(['work'],'performer',undefined,['tow']),'tow_workspace');
  assert.equal(classifyDiagnosticOrigin(['work'],'performer',null,['tow','service']),'tow_workspace');
  assert.equal(classifyDiagnosticOrigin(['work','me','money'],'performer',null,['tow']),'finance');
  assert.equal(classifyDiagnosticOrigin(['work'],'performer',undefined,['master']),'master_workspace');
  assert.equal(classifyDiagnosticOrigin(['work'],'performer',undefined,['master','tow']),'master_workspace');
  assert.equal(classifyDiagnosticOrigin(['work'],'performer','master',['tow']),'master_workspace');
  assert.equal(classifyDiagnosticOrigin(['work'],'performer','ecu',['tow']),'master_workspace');
  assert.equal(classifyDiagnosticOrigin(['work'],'performer','tow',['master','tow']),'tow_workspace');
  assert.equal(classifyDiagnosticOrigin(['moderation'],'moderator',null,['tow','moderator']),'moderation');
});
test('only exact single allowlisted origin can travel to support form and ticket',()=>{
  const q=diagnosticOriginQuery('order_detail');
  assert.equal(q,'?diagnosticOrigin=order_detail');
  assert.equal(readDiagnosticOrigin('#/support/new'+q),'order_detail');
  assert.equal(readDiagnosticOrigin('#/support/12345678-1234-4123-8123-123456789abc'+q),'order_detail');
  for(const hash of ['#/support/new?diagnosticOrigin=/order/private',
    '#/support/new?diagnosticOrigin=orders&token=private',
    '#/support/new?diagnosticOrigin=orders&diagnosticOrigin=garage',
    '#/orders?diagnosticOrigin=orders','#/support/new?diagnosticOrigin=orders?secret',
    '#/support/invalid?diagnosticOrigin=orders'])assert.equal(readDiagnosticOrigin(hash),null);
});
