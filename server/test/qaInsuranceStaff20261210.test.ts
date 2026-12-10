import {test} from 'node:test';
import assert from 'node:assert/strict';
import {knownStaffInvitationRefusal,staffInvitationPhoneValid} from '../../web/src/screens/qaInsuranceStaff20261210.ts';
test('known pre-write validation and unavailable recipient remain editable',()=>{
  assert.equal(knownStaffInvitationRefusal(400,'validation'),true);
  assert.equal(knownStaffInvitationRefusal(400,'invitation_unavailable'),true);
  assert.equal(knownStaffInvitationRefusal(409,'staff_assignment_exists'),true);
});
test('transport, permission, and unexpected error do not imply a failed write',()=>{
  for(const [status,code] of [[0,'network'],[500,'internal'],[403,'forbidden'],[409,'session_changed'],[400,'unknown']] as const)
    assert.equal(knownStaffInvitationRefusal(status,code),false);
});
test('invitation phone preflight rejects short or non-phone input',()=>{
  assert.equal(staffInvitationPhoneValid('1'),false);
  assert.equal(staffInvitationPhoneValid('+7 (900) 000-00-00'),true);
  assert.equal(staffInvitationPhoneValid('9000000000'),true);
  assert.equal(staffInvitationPhoneValid('abc9000000000'),false);
});
