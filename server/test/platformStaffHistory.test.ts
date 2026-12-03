import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectStaffHistory,staffHistoryLimit,type StaffHistoryAssignment,type StaffHistoryAuditRow} from '../src/domain/platformStaffHistory.ts';
import {decodeStaffOverview,decodeStaffHistory} from '../../web/src/screens/platformStaffHistoryView.ts';

const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',owner='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',employee='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const at=new Date('2026-11-02T10:00:00.000Z');
const pending:StaffHistoryAssignment={id,issuer_id:owner,subject_id:employee,staff_role:'accountant',accepted_at:null,ended_at:null,ended_by:null};
const active={...pending,accepted_at:at};
const ended={...active,ended_at:at,ended_by:owner};
const event=(action:string,actor_id:string):StaffHistoryAuditRow=>({action,actor_id,role:'accountant',subject_id:employee,created_at:at});
const invite=event('platform.staff_invited',owner),accept=event('platform.staff_accepted',employee),revoke=event('platform.staff_ended',owner);
test('history projects only explicit lifecycle fields and derived actor categories',()=>{
  const result=projectStaffHistory(ended,[invite,accept,revoke]);
  assert.deepEqual(result,{assignmentId:id,role:'accountant',coverage:'complete',events:[
    {type:'invited',actor:'owner',at:at.toISOString()},
    {type:'accepted',actor:'employee',at:at.toISOString()},
    {type:'ended',actor:'owner',at:at.toISOString()},
  ]});
  assert.ok(!JSON.stringify(result).includes(owner));
  assert.ok(!JSON.stringify(result).includes(employee));
  assert.deepEqual(decodeStaffHistory(result,id,'accountant'),result);
});
test('pending accepted declined and expired appointment histories differ',()=>{
  assert.equal(projectStaffHistory(pending,[invite]).coverage,'complete');
  assert.equal(projectStaffHistory(active,[invite,accept]).coverage,'complete');
  const declined=projectStaffHistory({...pending,ended_at:at,ended_by:employee},[invite,event('platform.staff_ended',employee)]);
  assert.equal(declined.coverage,'complete');assert.equal(declined.events[1].actor,'employee');
  const expired=projectStaffHistory({...pending,ended_at:at,ended_by:owner},[invite,event('platform.staff_invitation_expired',owner)]);
  assert.equal(expired.coverage,'complete');assert.equal(expired.events[1].type,'expired');
});
test('missing reordered duplicate or contradictory history remains partial',()=>{
  for(const rows of [[],[invite],[accept,invite,revoke],[invite,accept,accept,revoke],
    [invite,accept,event('platform.staff_ended',employee)],
    [invite,accept,event('platform.staff_invitation_expired',owner)]]){
    assert.equal(projectStaffHistory(ended,rows).coverage,'partial');
  }
});
test('history does not disclose invalid actor, metadata or time',()=>{
  const invalidRows=[{...accept,actor_id:'foreign'},{...accept,subject_id:owner},{...accept,role:'advertiser'},
    {...accept,created_at:new Date(NaN)},event('platform.staff_invite_attempt',owner)];
  const result=projectStaffHistory(active,[invite,...invalidRows]);
  assert.equal(result.coverage,'partial');
  assert.deepEqual(result.events,[{type:'invited',actor:'owner',at:at.toISOString()}]);
});
test('history is bounded even when duplicate audit rows exist',()=>{
  const result=projectStaffHistory(pending,Array.from({length:staffHistoryLimit+1},()=>invite));
  assert.equal(result.coverage,'partial');assert.equal(result.events.length,1);
});
test('client refuses wrong assignment or role and unexpected identity fields',()=>{
  const valid=projectStaffHistory(ended,[invite,accept,revoke]);
  assert.throws(()=>decodeStaffHistory(valid,owner,'accountant'));
  assert.throws(()=>decodeStaffHistory(valid,id,'analyst'));
  assert.throws(()=>decodeStaffHistory({...valid,events:[{...valid.events[0],actorId:owner}]},id,'accountant'));
  assert.throws(()=>decodeStaffHistory({...valid,events:[{...valid.events[0],at:'2026-02-31T10:00:00.000Z'}]},id,'accountant'));
});
test('client distinguishes partial coverage from an invalid claimed complete sequence',()=>{
  const partial={...projectStaffHistory(active,[accept]),coverage:'partial'};
  assert.equal(decodeStaffHistory(partial,id,'accountant').coverage,'partial');
  assert.throws(()=>decodeStaffHistory({...partial,coverage:'complete'},id,'accountant'));
  assert.throws(()=>decodeStaffHistory({...partial,events:[{...partial.events[0],actor:'owner'}]},id,'accountant'));
  assert.throws(()=>decodeStaffHistory({...partial,events:[partial.events[0],partial.events[0]]},id,'accountant'));
});
const counts=(role:string)=>({role,active:'0',blocked:'0',invited:'1',expired:'2',ended:'999999999999999999'});
test('owner summary preserves exact counts and canonical role order',()=>{
  const input={roles:[counts('advertiser'),counts('accountant'),counts('analyst')]};
  const rows=decodeStaffOverview(input);
  assert.deepEqual(rows.map(r=>r.role),['accountant','analyst','advertiser']);
  assert.equal(rows[0].ended,'999999999999999999');
});
test('owner summary rejects missing duplicate unknown roles and invalid counts',()=>{
  const rows=[counts('accountant'),counts('analyst'),counts('advertiser')];
  for(const input of [{roles:rows.slice(0,2)},{roles:[rows[0],rows[0],rows[2]]},{roles:[rows[0],rows[1],counts('admin')]},
    {roles:[{...rows[0],active:1},rows[1],rows[2]]},{roles:[{...rows[0],ended:'-1'},rows[1],rows[2]]},
    {roles:[{...rows[0],name:'hidden'},rows[1],rows[2]]},{roles:rows,total:123}]){
    assert.throws(()=>decodeStaffOverview(input));
  }
});

test('blocked summary count cannot exceed total accepted appointments',()=>{
  const rows=[counts('accountant'),counts('analyst'),counts('advertiser')];
  const valid={roles:[{...rows[0],active:'5',blocked:'2'},rows[1],rows[2]]};
  assert.equal(decodeStaffOverview(valid)[0].blocked,'2');
  assert.throws(()=>decodeStaffOverview({roles:[{...rows[0],active:'5',blocked:'6'},rows[1],rows[2]]}));
  assert.throws(()=>decodeStaffOverview({roles:[{...rows[0],blocked:'-1'},rows[1],rows[2]]}));
});
