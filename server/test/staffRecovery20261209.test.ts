import test from 'node:test';
import assert from 'node:assert/strict';
import {staffCount,staffDate,staffPeriod,partialStaffAccounting,uncertainStaffWrite} from '../../web/src/screens/staffRecovery20261209.ts';
test('staff count rejects negative, fractional and nonnumeric input',()=>{
  for(const x of ['-8','−8','1.5','',null,8])assert.equal(staffCount(x),false);
  for(const x of ['0','123','999999999999999999999'])assert.equal(staffCount(x),true);
});
test('invalid invoice date has explicit unavailable label',()=>{
  assert.equal(staffDate('invalid-date'),'Дата не подтверждена');
  assert.notEqual(staffDate('2026-12-01T12:00:00Z'),'Дата не подтверждена');
});
test('monthly period must have valid increasing dates',()=>{
  assert.equal(staffPeriod({from:'invalid-date',to:'2026-12-01'}),false);
  assert.equal(staffPeriod({from:'2026-12-01',to:'2026-12-01'}),false);
  assert.equal(staffPeriod({from:'2026-12-01',to:'2026-11-01'}),false);
  assert.equal(staffPeriod({from:'2026-11-01',to:'2026-12-01'}),true);
});
test('absent accounting aggregate is partial, zero is real data',()=>{
  const all={platformCredits:'0',platformDebits:'0',platformEntries:'0',clientPaymentEntries:'0',clientRefundEntries:'0'};
  assert.equal(partialStaffAccounting(all),false);
  assert.equal(partialStaffAccounting({...all,platformCredits:null}),true);
  assert.equal(partialStaffAccounting({}),true);
  assert.match(uncertainStaffWrite,/не подтверждён/);
});
