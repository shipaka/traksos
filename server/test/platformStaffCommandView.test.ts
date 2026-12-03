import {test} from 'node:test';
import assert from 'node:assert/strict';
import {staffCommandRequest,staffCommandReceipt,staffCommandFailure,staffCommandMessages,type StaffCommand} from '../../web/src/screens/platformStaffCommandView.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const invite:StaffCommand={kind:'invite',phone:'+79996664801',role:'accountant'};
const accept:StaffCommand={kind:'accept',id,role:'accountant'};
const end:StaffCommand={kind:'end',id};
const receipt={id,role:'accountant',state:'invited',expiresAt:'2026-12-03T10:00:00.000Z'};
test('staff command builds only fixed route and body',()=>{
  assert.deepEqual(staffCommandRequest(invite),{path:'/invite',body:{phone:'+79996664801',role:'accountant'}});
  assert.deepEqual(staffCommandRequest(accept),{path:'/'+id+'/accept',body:{}});
  assert.deepEqual(staffCommandRequest(end),{path:'/'+id+'/end',body:{}});
  assert.throws(()=>staffCommandRequest({kind:'end',id:'../manage'}));
});
test('staff command acknowledges only exact role and assignment receipts',()=>{
  assert.equal(staffCommandReceipt(invite,receipt),'invited');
  assert.equal(staffCommandReceipt(accept,{...receipt,state:'active'}),'accepted');
  assert.equal(staffCommandReceipt(end,{ended:true}),'ended');
  assert.equal(staffCommandReceipt(accept,{...receipt,id:other,state:'active'}),'uncertain');
  assert.equal(staffCommandReceipt(accept,receipt),'uncertain');
  assert.equal(staffCommandReceipt(invite,{...receipt,role:'analyst'}),'uncertain');
});
test('staff malformed or extra receipt is not success or certain rejection',()=>{
  for(const v of [null,[],{},true,{...receipt,extra:1},{...receipt,id:'invalid'},
    {...receipt,expiresAt:'2026-02-31T10:00:00.000Z'},{...receipt,state:'expired'}])
    assert.equal(staffCommandReceipt(invite,v),'uncertain');
  for(const v of [null,{ended:false},{ended:true,id},{ended:'true'}])assert.equal(staffCommandReceipt(end,v),'uncertain');
});
test('staff network and server failures remain ambiguous, known denial remains rejected',()=>{
  for(const status of [0,500,502,503,504,undefined,'400',200])assert.equal(staffCommandFailure(status),'uncertain');
  for(const status of [400,401,403,404,409,413,429])assert.equal(staffCommandFailure(status),'rejected');
  assert.match(staffCommandMessages.uncertain,/не подтверждён/);
});
