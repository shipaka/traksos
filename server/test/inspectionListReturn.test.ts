import test from 'node:test';
import assert from 'node:assert/strict';
import {createInspectionReturnContext,inspectionStageLabels,inspectionNoteValid,type InspectionReturnSnapshot} from '../../web/src/inspectionListReturn.ts';
const click={button:0,ctrlKey:false,metaKey:false,shiftKey:false,altKey:false,defaultPrevented:false};
const snapshot:InspectionReturnSnapshot={scope:'partner:inspection',route:'#/inspections/processing',caseId:'case-a',view:'history',search:'Scania',page:2};
test('inspection return is scoped to the same account, route and case, consumed once',()=>{
  const ctx=createInspectionReturnContext();
  ctx.remember(click,snapshot);
  ctx.navigate('#/inspections/case-a');
  assert.equal(ctx.route('another:inspection','case-a'),'#/inspections');
  assert.equal(ctx.route(snapshot.scope,'case-b'),'#/inspections');
  assert.equal(ctx.route(snapshot.scope,'case-a'),snapshot.route);
  ctx.navigate(snapshot.route);
  assert.equal(ctx.take('another:inspection',snapshot.route),null);
  assert.deepEqual(ctx.take(snapshot.scope,snapshot.route),snapshot);
  assert.equal(ctx.take(snapshot.scope,snapshot.route),null);
});
test('unrelated navigation, auth clear and modified clicks cannot restore private search',()=>{
  const ctx=createInspectionReturnContext();
  ctx.remember({...click,ctrlKey:true},snapshot);
  assert.equal(ctx.take(snapshot.scope,snapshot.route),null);
  ctx.remember(click,snapshot);ctx.navigate('#/support');
  assert.equal(ctx.take(snapshot.scope,snapshot.route),null);
  ctx.remember(click,snapshot);ctx.clear();
  assert.equal(ctx.take(snapshot.scope,snapshot.route),null);
});
test('refusal accepts a nonblank short reason, completion requires five characters',()=>{
  assert.equal(inspectionNoteValid('rejected','КЗ'),true);
  assert.equal(inspectionNoteValid('rejected','  '),false);
  assert.equal(inspectionNoteValid('completed','КЗ'),false);
  assert.equal(inspectionNoteValid('completed','Осмотр'),true);
});
test('stopped inspection does not pretend to advance through stages',()=>{
  assert.deepEqual(inspectionStageLabels('rejected'),[{label:'Отклонено',state:'current'}]);
  assert.deepEqual(inspectionStageLabels('cancelled'),[{label:'Отменено',state:'current'}]);
  assert.equal(inspectionStageLabels('completed').every(s=>s.state==='passed'),true);
  assert.equal(inspectionStageLabels('sent_to_partner').filter(s=>s.state==='current').length,1);
});
