import test from 'node:test';
import assert from 'node:assert/strict';
import {manualPhone,manualRoleError,validManualReceipt,validInviteReceipt,validInsuranceAccess} from '../../web/src/screens/adminAccountPresentation20261209.ts';
const phone='+79991234567',id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
test('manual phone and role checks match supported server categories',()=>{
  assert.equal(manualPhone('8 (999) 123-45-67'),phone);
  assert.equal(manualPhone('9991234567'),phone);
  assert.equal(manualPhone('7999123456789012'),null);
  assert.ok(manualRoleError([]));assert.ok(manualRoleError(['client','insurer']));
  assert.ok(manualRoleError(['tow','service']));assert.ok(manualRoleError(['driver','client']));
  assert.equal(manualRoleError(['master','service']),'');
  assert.equal(manualRoleError(['insurer','inspection_operator']),'');
});
test('receipts and access counts reject incomplete or inconsistent values',()=>{
  const user={id,phone,name:null,roles:['client']};
  assert.equal(validManualReceipt({user,activation:'sms_reset'},phone,['client']),true);
  assert.equal(validManualReceipt({user,activation:'sms_reset'},phone,['insurer']),false);
  const invite={user,temporaryPassword:'synthetic-fixture',expiresAt:'2026-12-10T00:00:00Z'};
  const now=Date.parse('2026-12-09T00:00:00Z');
  assert.equal(validInviteReceipt(invite,phone,now),true);
  assert.equal(validInviteReceipt({...invite,expiresAt:undefined},phone,now),false);
  assert.equal(validInviteReceipt(invite,phone,now+86400000),false);
  assert.equal(validInsuranceAccess({registrationOpen:true,primaryConfigured:false,registeredCount:0}),true);
  assert.equal(validInsuranceAccess({registrationOpen:true,primaryConfigured:false,registeredCount:-1}),false);
});
