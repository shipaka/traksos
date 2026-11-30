import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeAssignment,decodeAssignmentReceipt,decodeStaffPicker,decodeSla} from '../../web/src/screens/ownerAssignmentView.ts';
const id='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',requestId='33333333-3333-4333-8333-333333333333';
const row={id:'5',actorId:actor,requestId,generation:'0',assigneeId:actor,createdAt:'2026-11-30T00:00:00Z'};
const raw={caseId:id,status:'open',generation:'0',latestAssignmentId:'5',recordedAssigneeId:actor,effectiveAssigneeId:actor,routing:'assigned',history:[row],historyTruncated:false};
test('assignment history and receipt bind exact case, actor, request and generation',()=>{
  assert.equal(decodeAssignment(raw,id).effectiveAssigneeId,actor);
  assert.throws(()=>decodeAssignment(raw,actor));
  assert.throws(()=>decodeAssignment({...raw,latestAssignmentId:'6'},id));
  const pending={requestId,generation:'0',expectedLastAssignmentId:null,assigneeId:actor};
  assert.equal(decodeAssignmentReceipt({caseId:id,assignment:row,replayed:true},id,pending,actor).id,'5');
  assert.throws(()=>decodeAssignmentReceipt({caseId:id,assignment:{...row,actorId:id},replayed:true},id,pending,actor));
});
test('staff picker rejects duplicate and unrelated roles',()=>{
  const entry={id:actor,name:'Test',roles:['moderator']};
  assert.equal(decodeStaffPicker({items:[entry],truncated:false}).items.length,1);
  assert.throws(()=>decodeStaffPicker({items:[entry,entry],truncated:false}));
  assert.throws(()=>decodeStaffPicker({items:[{...entry,roles:['client']}],truncated:false}));
});
test('SLA snapshot rejects inconsistent deadlines, coverage and signal status',()=>{
  const item={caseId:id,generation:'0',priority:1,openedAt:10,dueAt:20,escalateAt:30,overdue:true,effectiveAssigneeId:actor,policyVersion:'test',signals:[{kind:'escalation',key:'a'.repeat(64)}]};
  const raw={coverage:'registered_disputes_only',asOf:40,policyVersion:'test',items:[item],invalidRows:0,truncated:false};
  assert.equal(decodeSla(raw).items[0].signals[0],'escalation');
  assert.throws(()=>decodeSla({...raw,items:[{...item,overdue:false}]}));
  assert.throws(()=>decodeSla({...raw,truncated:true}));
  assert.throws(()=>decodeSla({...raw,items:[{...item,signals:[{kind:'reminder',key:'a'.repeat(64)}]}]}));
});
