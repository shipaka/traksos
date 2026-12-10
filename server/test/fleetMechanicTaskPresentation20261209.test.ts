import test from 'node:test';
import assert from 'node:assert/strict';
import {taskDueLabel,pastTaskDue,taskHistoryTime,taskFilterMatches,taskNoteFields,validTaskPostResult,checkedTaskReceipt,type TaskCommand} from '../../web/src/screens/fleetMechanicTaskPresentation20261209.ts';
const id='11111111-1111-4111-8111-111111111111',scope='22222222-2222-4222-8222-222222222222',requestId='33333333-3333-4333-8333-333333333333';
const cmd:TaskCommand={kind:'action',taskId:id,body:{requestId,action:'report',expectedVersion:2}};
test('deadline is Moscow calendar date and only active work is overdue',()=>{
 const now=new Date('2026-12-09T21:05:00Z');
 assert.equal(pastTaskDue('2026-12-09',now),true);
 assert.equal(pastTaskDue('2026-12-10',now),false);
 assert.match(taskDueLabel('2026-12-09','in_progress',now),/09.12.2026.*срок прошёл/);
 assert.doesNotMatch(taskDueLabel('2026-12-09','accepted',now),/срок прошёл/);
 assert.match(taskHistoryTime('2026-12-09T21:05:00Z'),/МСК$/);
});
test('filters and action-specific note rules',()=>{
 assert.equal(taskFilterMatches('assigned','work'),true);
 assert.equal(taskFilterMatches('reported_done','review'),true);
 assert.equal(taskFilterMatches('cancelled','closed'),true);
 assert.equal(taskFilterMatches('accepted','work'),false);
 assert.equal(taskNoteFields.start.required,false);
 assert.equal(taskNoteFields.report.required,true);
});
test('POST must match exact task transition, version and replay marker',()=>{
 assert.equal(validTaskPostResult({id,state:'reported_done',version:3,replayed:false},cmd),true);
 for(const bad of [{},{id,state:'reported_done',version:2,replayed:false},{id:scope,state:'reported_done',version:3,replayed:false},{id,state:'accepted',version:3,replayed:false},{id,state:'reported_done',version:3}])assert.equal(validTaskPostResult(bad,cmd),false);
 assert.equal(validTaskPostResult({id,replayed:true},{kind:'create',body:{requestId}}),true);
});
test('receipt verifies request, scope and exact transition; no pending after restart',()=>{
 const receipt={requestId,scopeId:scope,confirmed:true,taskId:id,version:3,state:'reported_done'};
 assert.equal(checkedTaskReceipt(receipt,requestId,scope,cmd),'confirmed');
 assert.equal(checkedTaskReceipt({...receipt,version:4},requestId,scope,cmd),'invalid');
 assert.equal(checkedTaskReceipt({...receipt,taskId:scope},requestId,scope,cmd),'invalid');
 assert.equal(checkedTaskReceipt(receipt,requestId,id,cmd),'invalid');
 assert.equal(checkedTaskReceipt(receipt,requestId,scope),'confirmed');
 assert.equal(checkedTaskReceipt({...receipt,taskId:null},requestId,scope),'invalid');
 assert.equal(checkedTaskReceipt({requestId,scopeId:scope,confirmed:false},requestId,scope),'unconfirmed');
 assert.equal(checkedTaskReceipt(receipt,requestId,scope,{kind:'create',body:{requestId}}),'invalid');
});
