import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activeStaffAccount,eligibleStaffEmployee,excludedStaffPhones,staffEligibilityParams,staffEligibilitySql,type StaffAccount} from '../src/domain/platformStaffEligibility.ts';
const config={adminPhones:['+79990000001'],moderatorPhones:['+79990000002'],insurerPrimaryPhone:'+79990000003',recoveryContactPhone:'+79990000004'};
const account:StaffAccount={id:'a',phone:'+79996664801',name:null,roles:['client'],status:'active',owner_id:null,deleted_at:null,delete_requested_at:null,admin_preview_until:null};
test('only eligible standalone personal client or driver accounts are admitted',()=>{
  assert.equal(eligibleStaffEmployee(account,config),true);
  assert.equal(eligibleStaffEmployee({...account,roles:['driver']},config),true);
  for(const roles of [[],['client','driver'],['admin'],['moderator'],['service'],['master'],['insurer']])
    assert.equal(eligibleStaffEmployee({...account,roles},config),false);
});
test('existing account lifecycle and organization restrictions remain authoritative',()=>{
  for(const a of [undefined,{...account,status:'blocked'},{...account,owner_id:'b'},
    {...account,deleted_at:new Date()},{...account,delete_requested_at:new Date()},{...account,admin_preview_until:new Date()}]){
    assert.equal(activeStaffAccount(a),false);
    assert.equal(eligibleStaffEmployee(a,config),false);
  }
});
test('reserved identities never qualify even with a personal role',()=>{
  for(const phone of excludedStaffPhones(config))assert.equal(eligibleStaffEmployee({...account,phone},config),false);
  assert.deepEqual(staffEligibilityParams(config),[excludedStaffPhones(config),['client','driver']]);
});
test('SQL projection is parameterized and fails closed on missing account',()=>{
  for(const [phone,roles] of [[6,7],[2,3]] as const){
    const sql=staffEligibilitySql(phone,roles);
    assert.ok(sql.includes('$'+phone+'::text[]'));
    assert.ok(sql.includes('$'+roles+'::text[]'));
    for(const field of ['u.id is not null',"u.status='active'",'u.owner_id is null','u.deleted_at is null','u.delete_requested_at is null','u.admin_preview_until is null','cardinality(u.roles)=1'])assert.ok(sql.includes(field));
    assert.ok(sql.endsWith(',false)'));
    assert.ok(!sql.includes(config.adminPhones[0]));
  }
});
